"""Tools that take a PDF and give back a PDF."""

import shutil
from contextlib import contextmanager
from pathlib import Path
from typing import Literal

import pymupdf
from pydantic import BaseModel, Field

from .common import Result, ToolError, bundle, open_pdf, parse_ranges, save_pdf
from .convert import any_to_pdf
from .i18n import t
from .progress import report


class Box(BaseModel):
    """A rectangle on a page as displayed, in fractions of the page size."""

    page: int = Field(ge=0)
    x: float
    y: float
    w: float = Field(gt=0)
    h: float = Field(gt=0)

    def on(self, page: pymupdf.Page) -> pymupdf.Rect:
        width, height = page.rect.width, page.rect.height
        return pymupdf.Rect(
            self.x * width, self.y * height, (self.x + self.w) * width, (self.y + self.h) * height
        )


@contextmanager
def unrotated(page: pymupdf.Page):
    """Draw with rotation off. Yields the matrix from displayed to drawing coordinates.

    page.remove_rotation() would be simpler but misplaces everything on cropped pages.
    """
    rotation, matrix = page.rotation, pymupdf.Matrix(page.derotation_matrix)
    page.set_rotation(0)
    try:
        yield matrix
    finally:
        page.set_rotation(rotation)


# Organise -------------------------------------------------------------------

class Merge(BaseModel):
    bookmarks: bool = True


def merge(files: list[Path], opts: Merge, work: Path) -> Result:
    if len(files) < 2:
        raise ToolError(t("Add at least two files to merge."))
    out, toc = pymupdf.open(), []
    for i, path in enumerate(files):
        with any_to_pdf(path, work / str(i)) as doc:
            start = out.page_count
            toc.append([1, path.stem, start + 1])
            toc += [[level + 1, title, page + start] for level, title, page in doc.get_toc() if page > 0]
            out.insert_pdf(doc)
        report(i + 1, len(files) + 1)
    if opts.bookmarks:
        out.set_toc(toc)
    return Result(save_pdf(out, work / "merged.pdf"), {"pages": out.page_count})


class Split(BaseModel):
    mode: Literal["ranges", "every", "extract"] = "ranges"
    ranges: str = ""
    every: int = Field(1, ge=1)
    pages: list[int] = []


def split(files: list[Path], opts: Split, work: Path) -> Result:
    path = files[0]
    doc = open_pdf(path)
    if opts.mode == "extract":
        pages = sorted(set(opts.pages))
        if not pages or pages[0] < 0 or pages[-1] >= doc.page_count:
            raise ToolError(t("Select the pages you want to keep."))
        groups = [pages]
    elif opts.mode == "every":
        groups = [
            list(range(start, min(start + opts.every, doc.page_count)))
            for start in range(0, doc.page_count, opts.every)
        ]
    else:
        groups = parse_ranges(opts.ranges, doc.page_count)

    outputs = []
    for done, group in enumerate(groups):
        report(done, len(groups))
        part = open_pdf(path)
        part.select(group)
        first, last = group[0] + 1, group[-1] + 1
        label = "extract" if opts.mode == "extract" else f"{first}" if first == last else f"{first}-{last}"
        outputs.append(save_pdf(part, work / f"{path.stem}-{label}.pdf"))
    return Result(bundle(outputs, work / f"{path.stem}-split.zip"), {"files": len(outputs)})


class PageRef(BaseModel):
    index: int = Field(ge=0)
    rotate: Literal[0, 90, 180, 270] = 0


class Organize(BaseModel):
    pages: list[PageRef]


def organize(files: list[Path], opts: Organize, work: Path) -> Result:
    doc = open_pdf(files[0])
    order = [p.index for p in opts.pages]
    if not order:
        raise ToolError(t("Keep at least one page."))
    if len(set(order)) != len(order) or max(order) >= doc.page_count:
        raise ToolError(t("The page list doesn't match this document."))
    doc.select(order)
    for page, ref in zip(doc, opts.pages):
        page.set_rotation((page.rotation + ref.rotate) % 360)
    return Result(save_pdf(doc, work / f"{files[0].stem}-organized.pdf"), {"pages": doc.page_count})


class Compress(BaseModel):
    level: Literal["light", "balanced", "strong"] = "balanced"


def compress(files: list[Path], opts: Compress, work: Path) -> Result:
    dpi, quality = {"light": (200, 85), "balanced": (144, 70), "strong": (96, 45)}[opts.level]
    outputs, unchanged = [], 0
    for i, path in enumerate(files):
        doc = open_pdf(path)
        report(i, len(files))
        doc.rewrite_images(dpi_threshold=dpi + 20, dpi_target=dpi, quality=quality)
        report(i + 0.6, len(files))
        try:
            doc.subset_fonts()
        except Exception:
            pass  # some embedded fonts can't be subset; leaving them whole is fine
        out = work / str(i) / f"{path.stem}-compressed.pdf"
        out.parent.mkdir()
        doc.save(out, garbage=4, deflate=True, deflate_images=True, deflate_fonts=True, use_objstms=1, clean=True)
        if out.stat().st_size >= path.stat().st_size:
            shutil.copyfile(path, out)
            unchanged += 1
        outputs.append(out)
    meta: dict = {"before": sum(p.stat().st_size for p in files), "after": sum(p.stat().st_size for p in outputs)}
    if unchanged:
        meta["note"] = (
            t("This PDF is already as small as it gets, so it was left unchanged.") if len(files) == 1
            else t("{n} of {total} files were already as small as they get and were left unchanged.", n=unchanged, total=len(files))
        )
    return Result(bundle(outputs, work / "compressed.zip"), meta)


# Sign and redact ------------------------------------------------------------

class Sign(BaseModel):
    placements: list[Box]


def sign(files: list[Path], opts: Sign, work: Path) -> Result:
    if len(files) != 2 or not opts.placements:
        raise ToolError(t("Place your signature on a page first."))
    doc, xref = open_pdf(files[0]), 0
    for box in opts.placements:
        if box.page >= doc.page_count:
            raise ToolError(t("A signature is on a page that doesn't exist."))
        page = doc[box.page]
        rect, turn = box.on(page), page.rotation
        page.wrap_contents()
        with unrotated(page) as matrix:
            xref = page.insert_image(
                rect * matrix, filename=str(files[1]), xref=xref, keep_proportion=True, rotate=turn
            )
    return Result(save_pdf(doc, work / f"{files[0].stem}-signed.pdf"))


class Redact(BaseModel):
    areas: list[Box] = []
    terms: list[str] = []


def redact(files: list[Path], opts: Redact, work: Path) -> Result:
    """Deletes what is under each area. The black box is only what is left behind."""
    if not opts.areas:
        raise ToolError(t("Mark at least one area to redact."))
    doc = open_pdf(files[0])
    terms = [term.lower() for term in opts.terms if term.strip()]

    def mentions(*texts) -> bool:
        return any(term in str(text or "").lower() for term in terms for text in texts)

    by_page: dict[int, list[pymupdf.Rect]] = {}
    for area in opts.areas:
        if area.page >= doc.page_count:
            raise ToolError(t("An area is on a page that doesn't exist."))
        by_page.setdefault(area.page, []).append(area.on(doc[area.page]))

    for page in doc:
        report(page.number, doc.page_count)
        shown = by_page.get(page.number, [])
        with unrotated(page) as matrix:
            rects = [rect * matrix for rect in shown]
            # Form fields and comments keep their own copy of the text outside the page content.
            for widget in list(page.widgets()):
                if any(widget.rect.intersects(r) for r in rects) or mentions(widget.field_value):
                    page.delete_widget(widget)
            for annot in list(page.annots()):
                if any(annot.rect.intersects(r) for r in rects) or mentions(annot.info.get("content")):
                    page.delete_annot(annot)
            for link in page.get_links():
                if any(link["from"].intersects(r) for r in rects) or mentions(link.get("uri")):
                    page.delete_link(link)
            for rect in rects:
                page.add_redact_annot(rect, fill=(0, 0, 0), cross_out=False)
            if rects:
                page.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_PIXELS, graphics=1, text=0)

    toc = doc.get_toc()
    if any(mentions(entry[1]) for entry in toc):
        doc.set_toc([[lvl, t("Redacted") if mentions(title) else title, page] for lvl, title, page in toc])
    doc.set_metadata({})
    doc.del_xml_metadata()
    for name in list(doc.embfile_names()):
        doc.embfile_del(name)
    out = work / f"{files[0].stem}-redacted.pdf"
    doc.save(out, garbage=4, deflate=True, clean=True)
    return Result(out, {"areas": len(opts.areas)})


def find_text(path: Path, term: str) -> list[dict]:
    doc = open_pdf(path)
    hits = []
    for page in doc:
        width, height = page.rect.width, page.rect.height
        for found in page.search_for(term):
            r = found * page.rotation_matrix
            hits.append({
                "page": page.number, "x": r.x0 / width, "y": r.y0 / height,
                "w": r.width / width, "h": r.height / height,
            })
    return hits


# Stamps ---------------------------------------------------------------------

def stamp(page, anchor, offset, text, font, size, angle=0, opacity=1.0) -> None:
    """Write text at a displayed point, turned by angle around it."""
    page.wrap_contents()
    with unrotated(page) as matrix:
        anchor = anchor * matrix
        # insert_text rather than TextWriter, which ignores the offset of cropped pages.
        page.insert_font(fontname="SukaStamp", fontbuffer=font.buffer)
        page.insert_text(
            anchor + offset, text, fontname="SukaStamp", fontsize=size,
            morph=(anchor, pymupdf.Matrix(angle)), fill_opacity=opacity,
        )


class Watermark(BaseModel):
    text: str = Field("DRAFT", min_length=1, max_length=80)
    style: Literal["diagonal", "horizontal"] = "diagonal"
    opacity: int = Field(20, ge=5, le=100)


def watermark(files: list[Path], opts: Watermark, work: Path) -> Result:
    doc, font = open_pdf(files[0]), pymupdf.Font("hebo")
    text = opts.text.strip()
    if not text:
        raise ToolError(t("Type the text to stamp on each page."))
    for page in doc:
        report(page.number, doc.page_count)
        rect, turn = page.rect, page.rotation
        span = (rect.width**2 + rect.height**2) ** 0.5 * 0.6 if opts.style == "diagonal" else rect.width * 0.75
        size = min(span / font.text_length(text, 1), rect.height / 5)
        start = pymupdf.Point(-font.text_length(text, size) / 2, size * 0.35)
        middle = pymupdf.Point(rect.width / 2, rect.height / 2)
        stamp(page, middle, start, text, font, size, turn + (45 if opts.style == "diagonal" else 0), opts.opacity / 100)
    return Result(save_pdf(doc, work / f"{files[0].stem}-watermarked.pdf"))


class PageNumbers(BaseModel):
    position: Literal["left", "center", "right"] = "center"
    edge: Literal["bottom", "top"] = "bottom"
    style: Literal["n", "n_of_total", "page_n"] = "n"
    start: int = Field(1, ge=0, le=100000)
    skip_first: bool = False


def page_numbers(files: list[Path], opts: PageNumbers, work: Path) -> Result:
    doc, font, size, inset = open_pdf(files[0]), pymupdf.Font("helv"), 10, 36
    skipped = int(opts.skip_first)
    last = opts.start + doc.page_count - skipped - 1
    for page in doc:
        report(page.number, doc.page_count)
        if page.number < skipped:
            continue
        n = opts.start + page.number - skipped
        text = {"n": f"{n}", "n_of_total": f"{n} / {last}", "page_n": t("Page {n}", n=n)}[opts.style]
        width = font.text_length(text, size)
        x = {"left": inset, "center": (page.rect.width - width) / 2, "right": page.rect.width - inset - width}
        y = page.rect.height - 24 if opts.edge == "bottom" else 32
        stamp(page, pymupdf.Point(x[opts.position], y), pymupdf.Point(0, 0), text, font, size, page.rotation)
    return Result(save_pdf(doc, work / f"{files[0].stem}-numbered.pdf"))


# Passwords ------------------------------------------------------------------

class Password(BaseModel):
    password: str = Field("", max_length=127)


def protect(files: list[Path], opts: Password, work: Path) -> Result:
    if not opts.password:
        raise ToolError(t("Choose a password."))
    doc = open_pdf(files[0])
    out = work / f"{files[0].stem}-protected.pdf"
    doc.save(
        out, garbage=3, deflate=True, encryption=pymupdf.PDF_ENCRYPT_AES_256,
        user_pw=opts.password, owner_pw=opts.password,
    )
    return Result(out)


def unlock(files: list[Path], opts: Password, work: Path) -> Result:
    path = files[0]
    try:
        doc = pymupdf.open(path, filetype="pdf")
    except Exception as exc:
        raise ToolError(t("{name} could not be read. It may be damaged or not a PDF.", name=path.name)) from exc
    if not doc.needs_pass:
        raise ToolError(t("{name} opens without a password, so there is nothing to unlock.", name=path.name))
    if not doc.authenticate(opts.password):
        raise ToolError(t("That password doesn't open this file."))
    out = work / f"{path.stem}-unlocked.pdf"
    doc.save(out, garbage=3, deflate=True, encryption=pymupdf.PDF_ENCRYPT_NONE)
    return Result(out)
