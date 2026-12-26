"""Shared helpers for the tools."""

import os
import re
import subprocess
import tempfile
import threading
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

import pymupdf

from .i18n import t

IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".tif", ".tiff", ".bmp", ".gif"}
WORD_EXT = {".doc", ".docx", ".odt", ".rtf", ".txt"}
SLIDES_EXT = {".ppt", ".pptx", ".odp"}
SHEET_EXT = {".xls", ".xlsx", ".ods", ".csv"}
OFFICE_EXT = WORD_EXT | SLIDES_EXT | SHEET_EXT

OFFICE_TIMEOUT = int(os.environ.get("SUKA_OFFICE_TIMEOUT", "120"))
# LibreOffice is memory hungry, so only a couple run at once.
_office_slots = threading.Semaphore(int(os.environ.get("SUKA_OFFICE_WORKERS", "2")))


class ToolError(Exception):
    """A problem the person can act on. The message is shown to them as is."""


@dataclass
class Result:
    path: Path
    meta: dict = field(default_factory=dict)


def open_pdf(path: Path) -> pymupdf.Document:
    try:
        doc = pymupdf.open(path, filetype="pdf")
    except Exception as exc:
        raise ToolError(t("{name} could not be read. It may be damaged or not a PDF.", name=path.name)) from exc
    if doc.needs_pass:
        raise ToolError(t("{name} is password protected. Unlock it first, then try again.", name=path.name))
    if doc.page_count == 0:
        raise ToolError(t("{name} has no pages.", name=path.name))
    return doc


def save_pdf(doc: pymupdf.Document, path: Path) -> Path:
    doc.save(path, garbage=3, deflate=True)
    return path


def bundle(paths: list[Path], zip_path: Path) -> Path:
    """One file is returned as it is, several are zipped."""
    if len(paths) == 1:
        return paths[0]
    used: set[str] = set()
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in paths:
            name, n = path.name, 2
            while name.lower() in used:
                name, n = f"{path.stem} ({n}){path.suffix}", n + 1
            used.add(name.lower())
            archive.write(path, name)
    return zip_path


def parse_ranges(text: str, page_count: int) -> list[list[int]]:
    """'1-3, 5, 8-' becomes zero-based page lists, one for each comma separated part."""
    groups = []
    for part in (p.strip() for p in text.split(",")):
        if not part:
            continue
        match = re.fullmatch(r"(\d+)(\s*-\s*(\d*))?", part)
        if not match:
            raise ToolError(t("“{part}” is not a page range. Use numbers such as 1-3, 5, 8-.", part=part))
        first = int(match[1])
        last = first if not match[2] else int(match[3] or page_count)
        if not 1 <= first <= last <= page_count:
            raise ToolError(t("“{part}” is outside this document, which has {pages} pages.", part=part, pages=page_count))
        groups.append(list(range(first - 1, last)))
    if not groups:
        raise ToolError(t("Enter at least one page or range, such as 1-3."))
    return groups


def office_to_pdf(path: Path, out_dir: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    # A private profile per run lets conversions happen side by side.
    with _office_slots, tempfile.TemporaryDirectory(prefix="suka-lo-") as profile:
        try:
            subprocess.run(
                [
                    "soffice", f"-env:UserInstallation={Path(profile).as_uri()}",
                    "--headless", "--norestore", "--convert-to", "pdf",
                    "--outdir", str(out_dir), str(path),
                ],
                capture_output=True, timeout=OFFICE_TIMEOUT, check=False,
            )
        except FileNotFoundError as exc:
            raise ToolError(t("LibreOffice is not installed on the server, so Office files can't be converted.")) from exc
        except subprocess.TimeoutExpired as exc:
            raise ToolError(t("{name} took too long to convert.", name=path.name)) from exc
    out = out_dir / f"{path.stem}.pdf"
    if not out.exists():
        raise ToolError(t("{name} could not be converted. Check that it opens normally.", name=path.name))
    return out
