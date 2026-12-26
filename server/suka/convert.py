"""Conversions to and from PDF."""

import io
import logging
import math
import re
from contextvars import ContextVar
from functools import cache
from pathlib import Path
from typing import Literal

import pymupdf
from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter
from PIL import Image, ImageOps
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.util import Emu, Pt
from pydantic import BaseModel, Field

from .common import IMAGE_EXT, Result, ToolError, bundle, office_to_pdf, open_pdf, save_pdf
from .i18n import t
from .progress import report

MAX_PIXELS = 50_000_000
SCAN_NOTE = "This PDF has no text layer, it is probably a scan, so its pages came through as pictures."
PAPER = {"a4": (595, 842), "letter": (612, 792)}


# To PDF ---------------------------------------------------------------------

class ImagesToPdf(BaseModel):
    size: Literal["fit", "a4", "letter"] = "a4"
    margin: Literal["none", "small", "large"] = "small"


def add_image_pages(doc: pymupdf.Document, path: Path, size: str, margin: int) -> None:
    try:
        image = Image.open(path)
        frames = getattr(image, "n_frames", 1) if image.format == "TIFF" else 1
        if image.width * image.height > MAX_PIXELS * 2:
            raise ToolError(t("{name} is too large to place on a page.", name=path.name))
        for index in range(frames):
            image.seek(index)
            dpi = float(image.info.get("dpi", (96, 96))[0] or 96)
            dpi = dpi if 72 <= dpi <= 1200 else 96
            if image.format == "JPEG" and image.getexif().get(0x0112, 1) == 1:
                width, height, data = image.width, image.height, path.read_bytes()
            else:
                frame = ImageOps.exif_transpose(image)
                clear = "transparency" in frame.info or frame.mode in ("RGBA", "LA", "PA")
                frame = frame.convert("RGBA" if clear else "RGB")
                buffer = io.BytesIO()
                if image.format == "JPEG":
                    frame.save(buffer, "JPEG", quality=95)
                else:
                    frame.save(buffer, "PNG")
                width, height, data = frame.width, frame.height, buffer.getvalue()

            if size == "fit":
                scale = min(72 / dpi, 14000 / max(width, height))
                page_w = max(width * scale, 3) + 2 * margin
                page_h = max(height * scale, 3) + 2 * margin
            else:
                page_w, page_h = PAPER[size]
                if width > height:
                    page_w, page_h = page_h, page_w
            page = doc.new_page(width=page_w, height=page_h)
            page.insert_image(page.rect + (margin, margin, -margin, -margin), stream=data)
    except ToolError:
        raise
    except Exception as exc:
        raise ToolError(t("{name} could not be read as an image.", name=path.name)) from exc


def images_to_pdf(files: list[Path], opts: ImagesToPdf, work: Path) -> Result:
    doc = pymupdf.open()
    margin = {"none": 0, "small": 24, "large": 56}[opts.margin]
    for i, path in enumerate(files):
        report(i, len(files))
        add_image_pages(doc, path, opts.size, margin)
    name = files[0].stem if len(files) == 1 else "images"
    return Result(save_pdf(doc, work / f"{name}.pdf"), {"pages": doc.page_count})


class NoOptions(BaseModel):
    pass


def office_files_to_pdf(files: list[Path], opts: NoOptions, work: Path) -> Result:
    outputs = []
    for i, path in enumerate(files):
        report(i, len(files))
        outputs.append(office_to_pdf(path, work / str(i)))
    return Result(bundle(outputs, work / "converted.zip"))


def any_to_pdf(path: Path, work: Path) -> pymupdf.Document:
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        return open_pdf(path)
    if suffix in IMAGE_EXT:
        doc = pymupdf.open()
        add_image_pages(doc, path, "a4", 24)
        return doc
    return open_pdf(office_to_pdf(path, work))


# From PDF -------------------------------------------------------------------

class PdfToImages(BaseModel):
    format: Literal["jpg", "png"] = "jpg"
    dpi: int = Field(150, ge=36, le=600)


def pdf_to_images(files: list[Path], opts: PdfToImages, work: Path) -> Result:
    outputs = []
    for i, path in enumerate(files):
        doc = open_pdf(path)
        folder = work / str(i)
        folder.mkdir()
        digits = len(str(doc.page_count))
        for page in doc:
            report(i + page.number / doc.page_count, len(files))
            inches = page.rect.width * page.rect.height / 72**2
            dpi = min(opts.dpi, int(math.sqrt(MAX_PIXELS / max(inches, 0.01))))
            suffix = f"-{page.number + 1:0{digits}}" if doc.page_count > 1 else ""
            out = folder / f"{path.stem}{suffix}.{opts.format}"
            pixmap = page.get_pixmap(dpi=dpi)
            pixmap.save(out, jpg_quality=90) if opts.format == "jpg" else pixmap.save(out)
            outputs.append(out)
    return Result(bundle(outputs, work / f"{files[0].stem}-images.zip"), {"images": len(outputs)})


def has_text(doc: pymupdf.Document) -> bool:
    return any(page.get_text().strip() for page in doc)


_word_job: ContextVar[dict | None] = ContextVar("word_job", default=None)


class _PageLog(logging.Handler):
    """pdf2docx only tells how far it is through its log: every page is parsed, then written."""

    def emit(self, record: logging.LogRecord) -> None:
        job = _word_job.get()
        if not job:
            return
        if "[4/4]" in str(record.msg):
            job["half"] = 1
        elif record.msg == "(%d/%d) Page %d":
            done, total = record.args[0], record.args[1]
            report(job["file"] + (job["half"] + (done - 1) / total) / 2, job["files"])


@cache
def _load_pdf2docx():
    from pdf2docx import Converter

    root = logging.getLogger()
    for handler in root.handlers:
        handler.setLevel(max(handler.level, logging.WARNING))
    root.addHandler(_PageLog(logging.INFO))
    root.setLevel(logging.INFO)
    return Converter


def pdf_to_word(files: list[Path], opts: NoOptions, work: Path) -> Result:
    Converter = _load_pdf2docx()
    outputs, meta = [], {}
    for i, path in enumerate(files):
        with open_pdf(path) as doc:
            if not has_text(doc):
                meta["note"] = t(SCAN_NOTE)
        out = work / str(i) / f"{path.stem}.docx"
        out.parent.mkdir()
        _word_job.set({"file": i, "files": len(files), "half": 0})
        converter = Converter(str(path))
        try:
            converter.convert(str(out))
        except Exception as exc:
            raise ToolError(t("{name} has a layout that could not be turned into a Word document.", name=path.name)) from exc
        finally:
            converter.close()
        outputs.append(out)
    return Result(bundle(outputs, work / "word-documents.zip"), meta)


def _visible(span: dict) -> bool:
    # OCR layers are neither filled (16) nor stroked (32); the scan already shows those words.
    return bool(span["text"].strip()) and bool(span.get("char_flags", 16) & 48)


def _text_groups(page: pymupdf.Page) -> list[list[dict]]:
    """Horizontal lines, grouped into one text box when they are stacked like a paragraph."""
    groups = []
    for block in page.get_text("dict")["blocks"]:
        current: list[dict] = []
        for line in block.get("lines", []):
            spans = [s for s in line["spans"] if _visible(s)]
            if not spans or abs(line["dir"][1]) > 0.01 or line["dir"][0] < 0:
                continue
            line = {"bbox": line["bbox"], "spans": [s for s in line["spans"] if s["text"]]}
            if current:
                above = current[-1]["bbox"]
                height = above[3] - above[1]
                pitch = line["bbox"][1] - above[1]
                if not (0.6 * height < pitch < 2 * height and abs(line["bbox"][0] - current[0]["bbox"][0]) < height):
                    groups.append(current)
                    current = []
            current.append(line)
        if current:
            groups.append(current)
    return groups


def _upright_copy(source: pymupdf.Document) -> pymupdf.Document:
    source.bake()  # comments and form fields become part of the page
    doc = pymupdf.open()
    for page in source:
        turn, size = page.rotation, page.rect
        target = doc.new_page(width=size.width, height=size.height)
        if page.get_contents():
            page.set_rotation(0)
            target.show_pdf_page(target.rect, source, page.number, rotate=-turn)
    return doc


def pdf_to_slides(files: list[Path], opts: NoOptions, work: Path) -> Result:
    outputs, meta = [], {}
    for i, path in enumerate(files):
        doc = _upright_copy(open_pdf(path))
        if not has_text(doc):
            meta["note"] = t(SCAN_NOTE)
        deck = Presentation()
        first = doc[0].rect
        fit = min(1, 4000 / max(first.width, first.height))
        deck.slide_width, deck.slide_height = Pt(first.width * fit), Pt(first.height * fit)

        for page in doc:
            report(i + page.number / doc.page_count, len(files))
            slide = deck.slides.add_slide(deck.slide_layouts[6])
            scale = min(first.width / page.rect.width, first.height / page.rect.height) * fit
            left = (first.width * fit - page.rect.width * scale) / 2
            top = (first.height * fit - page.rect.height * scale) / 2
            groups = _text_groups(page)

            # Text becomes editable boxes; everything else is one picture behind them.
            for group in groups:
                for line in group:
                    page.add_redact_annot(line["bbox"], fill=False, cross_out=False)
            if groups:
                page.apply_redactions(images=0, graphics=0, text=0)
            pixmap = page.get_pixmap(dpi=min(200, int(math.sqrt(MAX_PIXELS / (page.rect.width * page.rect.height)) * 72)))
            if pixmap.samples.strip(b"\xff"):  # skip a blank white page; is_unicolor is very slow
                slide.shapes.add_picture(
                    io.BytesIO(pixmap.tobytes("png")), Pt(left), Pt(top),
                    Pt(page.rect.width * scale), Pt(page.rect.height * scale),
                )

            for group in groups:
                x0 = min(line["bbox"][0] for line in group)
                x1 = max(line["bbox"][2] for line in group)
                y0, y1 = group[0]["bbox"][1], group[-1]["bbox"][3]
                # A little wider than the text, as the font may be replaced by a wider one.
                box = slide.shapes.add_textbox(
                    Pt(left + x0 * scale), Pt(top + y0 * scale), Pt(((x1 - x0) * 1.15 + 6) * scale), Pt((y1 - y0) * scale)
                )
                frame = box.text_frame
                frame.word_wrap = False
                frame.margin_left = frame.margin_right = frame.margin_top = frame.margin_bottom = Emu(0)
                pitch = (group[-1]["bbox"][1] - y0) / (len(group) - 1) if len(group) > 1 else 0
                for n, line in enumerate(group):
                    paragraph = frame.paragraphs[0] if n == 0 else frame.add_paragraph()
                    if pitch:
                        paragraph.line_spacing = Pt(pitch * scale)
                    for span in line["spans"]:
                        run = paragraph.add_run()
                        run.text = re.sub(r"[\x00-\x08\x0b-\x1f]", "", span["text"])
                        run.font.size = Pt(max(1, round(span["size"] * scale, 1)))
                        run.font.name = re.split(r"[-,]", span["font"].split("+")[-1])[0]
                        run.font.bold = bool(span["flags"] & 16)
                        run.font.italic = bool(span["flags"] & 2)
                        run.font.color.rgb = RGBColor.from_string(f"{span['color'] & 0xFFFFFF:06X}")
        out = work / str(i) / f"{path.stem}.pptx"
        out.parent.mkdir()
        deck.save(out)
        outputs.append(out)
    return Result(bundle(outputs, work / "presentations.zip"), meta)


def _cell_value(text: str | None):
    text = re.sub(r"[\x00-\x08\x0b-\x1f]", "", (text or "")).strip()
    # Only unambiguous numbers are converted, so codes such as 00412 stay as typed.
    if re.fullmatch(r"-?(0|[1-9]\d{0,14}|[1-9]\d{0,2}(,\d{3})+)(\.\d+)?", text):
        plain = text.replace(",", "")
        return float(plain) if "." in plain else int(plain)
    return text


def pdf_to_excel(files: list[Path], opts: NoOptions, work: Path) -> Result:
    outputs, meta, total = [], {}, 0
    for i, path in enumerate(files):
        doc = open_pdf(path)
        book = Workbook()
        book.remove(book.active)
        for page in doc:
            report(i + page.number / doc.page_count, len(files))
            for n, table in enumerate(page.find_tables().tables, 1):
                rows = [r for r in table.extract() if any(c and c.strip() for c in r)]
                if rows:
                    total += 1
                    _fill_sheet(book.create_sheet(t("Page {n} table {table}", n=page.number + 1, table=n)), rows, header=True)
        if not book.worksheets:
            if not has_text(doc):
                raise ToolError(t("{name} has no text in it. It looks like a scan, which can't become a spreadsheet.", name=path.name))
            meta["note"] = t("No tables were found, so the text was laid out in rows instead.")
            for page in doc:
                rows: dict[int, list] = {}
                for x0, y0, _, _, text, *_ in sorted(page.get_text("blocks"), key=lambda b: (round(b[1]), b[0])):
                    rows.setdefault(round(y0), []).append(text)
                _fill_sheet(book.create_sheet(t("Page {n}", n=page.number + 1)), list(rows.values()), header=False)
        out = work / str(i) / f"{path.stem}.xlsx"
        out.parent.mkdir()
        book.save(out)
        outputs.append(out)
    if total:
        meta["tables"] = total
    return Result(bundle(outputs, work / "spreadsheets.zip"), meta)


def _fill_sheet(sheet, rows: list[list], header: bool) -> None:
    widths: dict[int, int] = {}
    for r, row in enumerate(rows, 1):
        for c, raw in enumerate(row, 1):
            value = _cell_value(raw)
            cell = sheet.cell(r, c)
            cell.value = value
            if isinstance(value, str) and value:
                cell.data_type = "s"  # text starting with "=" must not become a formula
            if header and r == 1:
                cell.font = Font(bold=True)
            longest = max((len(part) for part in str(value).split("\n")), default=0)
            widths[c] = max(widths.get(c, 0), longest)
    for c, width in widths.items():
        sheet.column_dimensions[get_column_letter(c)].width = min(max(width + 2, 8), 60)
