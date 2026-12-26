"""HTTP layer: one endpoint per tool, nothing written to disk."""

import json
import logging
import mimetypes
import os
import re
import shutil
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Literal
from urllib.parse import quote

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, ValidationError

from . import convert, edit, i18n, memory, progress
from .common import IMAGE_EXT, OFFICE_EXT, SHEET_EXT, SLIDES_EXT, WORD_EXT, Result, ToolError
from .i18n import t

memory.use_ram_only()
log = logging.getLogger("suka")
MAX_BYTES = int(os.environ.get("SUKA_MAX_MB", "200")) * 1024 * 1024
WEB_DIST = Path(__file__).resolve().parents[2] / "web" / "dist"
PDF = {".pdf"}
Lang = Literal["id", "en"]


@dataclass
class Tool:
    run: Callable[..., Result]
    options: type[BaseModel]
    accepts: set[str]
    max_files: int = 1


TOOLS = {
    "merge": Tool(edit.merge, edit.Merge, PDF | IMAGE_EXT | OFFICE_EXT, 100),
    "split": Tool(edit.split, edit.Split, PDF),
    "organize": Tool(edit.organize, edit.Organize, PDF),
    "compress": Tool(edit.compress, edit.Compress, PDF, 50),
    "image-to-pdf": Tool(convert.images_to_pdf, convert.ImagesToPdf, IMAGE_EXT, 200),
    "word-to-pdf": Tool(convert.office_files_to_pdf, convert.NoOptions, WORD_EXT, 20),
    "powerpoint-to-pdf": Tool(convert.office_files_to_pdf, convert.NoOptions, SLIDES_EXT, 20),
    "excel-to-pdf": Tool(convert.office_files_to_pdf, convert.NoOptions, SHEET_EXT, 20),
    "pdf-to-image": Tool(convert.pdf_to_images, convert.PdfToImages, PDF, 20),
    "pdf-to-word": Tool(convert.pdf_to_word, convert.NoOptions, PDF, 20),
    "pdf-to-powerpoint": Tool(convert.pdf_to_slides, convert.NoOptions, PDF, 20),
    "pdf-to-excel": Tool(convert.pdf_to_excel, convert.NoOptions, PDF, 20),
    "sign": Tool(edit.sign, edit.Sign, PDF | {".png"}, 2),
    "redact": Tool(edit.redact, edit.Redact, PDF),
    "watermark": Tool(edit.watermark, edit.Watermark, PDF),
    "page-numbers": Tool(edit.page_numbers, edit.PageNumbers, PDF),
    "protect": Tool(edit.protect, edit.Password, PDF),
    "unlock": Tool(edit.unlock, edit.Password, PDF),
}

app = FastAPI(title="Suka PDF", docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)


@app.exception_handler(ToolError)
def tool_error(_, exc: ToolError):
    return JSONResponse({"detail": str(exc)}, status_code=422)


def safe_name(name: str | None) -> str:
    name = re.sub(r'[\x00-\x1f\x7f<>:"/\\|?*]', "_", (name or "").replace("\\", "/").split("/")[-1]).strip(". ")
    stem, dot, suffix = (name or "file").rpartition(".")
    # Names are limited in bytes on disk, and tools add a suffix of their own.
    return (stem or suffix).encode()[:180].decode(errors="ignore") + (f".{suffix[:10]}" if dot and stem else "")


def store(files: list[UploadFile], accepts: set[str], folder: Path) -> list[Path]:
    paths, total = [], 0
    for i, upload in enumerate(files):
        name = safe_name(upload.filename)
        if Path(name).suffix.lower() not in accepts:
            raise ToolError(t("{name} is not a type this tool can open.", name=name))
        target = folder / str(i) / name
        target.parent.mkdir(parents=True)
        with target.open("wb") as out:
            while chunk := upload.file.read(1 << 20):
                total += len(chunk)
                if total > MAX_BYTES:
                    raise ToolError(t("Those files add up to more than {mb} MB, the limit for one job.", mb=MAX_BYTES >> 20))
                out.write(chunk)
        paths.append(target)
    return paths


@app.get("/api/health")
def health():
    return {"ok": True, "office": shutil.which("soffice") is not None}


@app.post("/api/find")
def find(file: UploadFile = File(...), term: str = Form(..., min_length=1, max_length=200), x_lang: Lang = Header("id")):
    i18n.lang.set(x_lang)
    with tempfile.TemporaryDirectory(prefix="suka-") as tmp:
        return {"hits": edit.find_text(store([file], PDF, Path(tmp))[0], term.strip())}


@app.get("/api/progress/{job}")
async def job_progress(job: str):
    return JSONResponse({"part": progress.read(job)}, headers={"Cache-Control": "no-store"})


# Plain "def" on purpose: FastAPI runs it in a worker thread, so long jobs don't block others.
@app.post("/api/tools/{tool_id}")
def run_tool(
    tool_id: str,
    files: list[UploadFile] = File(...),
    options: str = Form("{}"),
    job: str = Form("", max_length=64),
    x_lang: Lang = Header("id"),
):
    i18n.lang.set(x_lang)
    tool = TOOLS.get(tool_id)
    if not tool:
        raise HTTPException(404, t("There is no such tool."))
    if len(files) > tool.max_files:
        raise ToolError(t("This tool takes up to {n} files at a time.", n=tool.max_files))
    try:
        opts = tool.options.model_validate(json.loads(options))
    except (ValidationError, ValueError) as exc:
        raise ToolError(t("Some of the settings are not valid. Check them and try again.")) from exc

    progress.begin(job)
    try:
        # The folder is in RAM (see memory.py) and gone before the first byte of the result is sent.
        with tempfile.TemporaryDirectory(prefix="job-") as folder:
            tmp = Path(folder)
            paths = store(files, tool.accepts, tmp / "in")
            work = tmp / "out"
            work.mkdir()
            result = tool.run(paths, opts, work)
            name, body = result.path.name, result.path.read_bytes()
    except ToolError:
        raise
    except Exception as exc:
        log.exception("%s failed", tool_id)
        raise HTTPException(500, t("Something went wrong with this file. It may use a feature we can't handle.")) from exc
    finally:
        progress.finish(job)
    return Response(
        body,
        media_type=mimetypes.guess_type(name)[0] or "application/octet-stream",
        headers={
            "Content-Disposition": f"attachment; filename*=utf-8''{quote(name)}",
            "X-Result": quote(json.dumps({"name": name, **result.meta})),
            "Cache-Control": "no-store",
        },
    )


@app.get("/{path:path}", include_in_schema=False)
def web(path: str):
    if path.startswith("api/"):
        raise HTTPException(404, "Not found")
    target = (WEB_DIST / path).resolve()
    if path and target.is_file() and target.is_relative_to(WEB_DIST):
        return FileResponse(target)
    index = WEB_DIST / "index.html"
    if not index.exists():
        raise HTTPException(404, "The web app is not built yet. Run: npm --prefix web run build")
    return FileResponse(index, headers={"Cache-Control": "no-cache"})
