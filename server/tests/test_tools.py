"""Runs every tool through the HTTP API with files made on the spot."""

import io
import json
import re
import shutil
import tempfile
import zipfile
from pathlib import Path
from urllib.parse import unquote

import pymupdf
import pytest
from docx import Document
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook
from PIL import Image
from pptx import Presentation

from suka import convert, edit, i18n, memory, progress
from suka.app import app

client = TestClient(app, headers={"X-Lang": "en"})
needs_office = pytest.mark.skipif(not shutil.which("soffice"), reason="LibreOffice not installed")


def pdf(pages=3, text="Secret code 4471", rotation=0, crop=False, **save) -> bytes:
    doc = pymupdf.open()
    for n in range(pages):
        page = doc.new_page()
        page.insert_text((72, 100), f"Page {n + 1}")
        page.insert_text((72, 140), text)
        page.insert_text((72, 180), "Keep this line")
        if crop:
            page.set_cropbox(pymupdf.Rect(40, 60, 500, 700))
        page.set_rotation(rotation)
    return doc.tobytes(**save)


def image(fmt="PNG", size=(400, 300)) -> bytes:
    buffer = io.BytesIO()
    Image.effect_noise(size, 80).convert("RGB").save(buffer, fmt)
    return buffer.getvalue()


def run(tool, *files, status=200, **options):
    response = client.post(
        f"/api/tools/{tool}",
        files=[("files", file) for file in files],
        data={"options": json.dumps(options)},
    )
    assert response.status_code == status, response.text[:500]
    if status == 200:
        response.meta = json.loads(unquote(response.headers["x-result"]))
    return response


def read(response):
    return pymupdf.open(stream=response.content, filetype="pdf")


def names(response):
    return zipfile.ZipFile(io.BytesIO(response.content)).namelist()


def test_merge_keeps_order_and_adds_bookmarks():
    doc = read(run("merge", ("b.pdf", pdf(2, "Second")), ("a.png", image()), ("c.pdf", pdf(1, "Third"))))
    assert doc.page_count == 4
    assert "Second" in doc[0].get_text() and "Third" in doc[3].get_text()
    assert [entry[1:] for entry in doc.get_toc()] == [["b", 1], ["a", 3], ["c", 4]]


def test_split_modes():
    file = ("doc.pdf", pdf(5))
    assert names(run("split", file, mode="ranges", ranges="1-2, 4-")) == ["doc-1-2.pdf", "doc-4-5.pdf"]
    assert len(names(run("split", file, mode="every", every=2))) == 3
    kept = read(run("split", file, mode="extract", pages=[4, 0]))
    assert "Page 1" in kept[0].get_text() and "Page 5" in kept[1].get_text()
    assert "5 pages" in run("split", file, mode="ranges", ranges="4-9", status=422).json()["detail"]


def test_organize():
    doc = read(run("organize", ("d.pdf", pdf(3)), pages=[{"index": 2, "rotate": 90}, {"index": 0}]))
    assert doc.page_count == 2 and doc[0].rotation == 90 and "Page 3" in doc[0].get_text()


def test_compress_shrinks_images():
    source = pymupdf.open()
    source.new_page().insert_image((50, 50, 350, 350), stream=image("JPEG", (2400, 2400)))
    meta = run("compress", ("big.pdf", source.tobytes()), level="strong").meta
    assert meta["after"] < meta["before"] / 3


@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
@pytest.mark.parametrize("crop", [False, True])
def test_redact_removes_the_text_under_the_box(rotation, crop):
    data = pdf(1, rotation=rotation, crop=crop)
    hits = client.post("/api/find", files={"file": ("d.pdf", data)}, data={"term": "4471"}).json()["hits"]
    assert len(hits) == 1
    # The hit must cover ink where the page is displayed, which is what the browser draws on.
    shown = pymupdf.open(stream=data, filetype="pdf")[0]
    r, h = shown.rect, hits[0]
    clip = pymupdf.Rect(h["x"] * r.width, h["y"] * r.height, (h["x"] + h["w"]) * r.width, (h["y"] + h["h"]) * r.height)
    assert not shown.get_pixmap(clip=clip, dpi=150).is_unicolor

    response = run("redact", ("d.pdf", data), areas=hits, terms=["4471"])
    text = read(response)[0].get_text()
    assert "4471" not in text and "Keep this line" in text and "Secret code" in text
    assert b"4471" not in read(response).tobytes(expand=255, garbage=4)


def test_redact_clears_fields_bookmarks_and_metadata():
    doc = pymupdf.open(stream=pdf(2), filetype="pdf")
    widget = pymupdf.Widget()
    widget.field_name, widget.field_type = "code", pymupdf.PDF_WIDGET_TYPE_TEXT
    widget.rect, widget.field_value = pymupdf.Rect(72, 300, 200, 320), "4471"
    doc[1].add_widget(widget)
    doc.set_toc([[1, "Code 4471", 1]])
    doc.set_metadata({"title": "4471"})
    area = {"page": 0, "x": 0, "y": 0, "w": 1, "h": 1}
    out = read(run("redact", ("d.pdf", doc.tobytes()), areas=[area], terms=["4471"]))
    assert not list(out[1].widgets())
    assert "4471" not in str(out.get_toc()) + str(out.metadata)
    assert out[0].get_text().strip() == ""


@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
@pytest.mark.parametrize("crop", [False, True])
def test_sign_places_image_where_shown(rotation, crop):
    buffer = io.BytesIO()
    picture = Image.new("RGBA", (200, 200), (255, 0, 0, 255))
    picture.paste((0, 0, 255, 255), (0, 0, 200, 100))  # blue on top, so a turned image is noticed
    picture.save(buffer, "PNG")
    data = pdf(1, rotation=rotation, crop=crop)
    shown = pymupdf.open(stream=data, filetype="pdf")[0].rect
    spot = {"page": 0, "x": 0.5, "y": 0.5, "w": 0.2, "h": 0.2 * shown.width / shown.height}
    page = read(run("sign", ("d.pdf", data), ("s.png", buffer.getvalue()), placements=[spot]))[0]
    pixmap = page.get_pixmap()
    x, top, tall = int(pixmap.width * 0.6), pixmap.height * 0.5, pixmap.height * spot["h"]
    assert pixmap.pixel(x, int(top + tall * 0.25)) == (0, 0, 255)
    assert pixmap.pixel(x, int(top + tall * 0.75)) == (255, 0, 0)


@pytest.mark.parametrize("rotation", [0, 90, 180, 270])
def test_page_number_sits_at_the_bottom_as_shown(rotation):
    blank = pymupdf.open()
    page = blank.new_page()
    page.set_cropbox(pymupdf.Rect(40, 60, 500, 700))
    page.set_rotation(rotation)
    pixmap = read(run("page-numbers", ("d.pdf", blank.tobytes()), style="page_n"))[0].get_pixmap()
    gray = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples).convert("L")
    left, top, right, bottom = gray.point(lambda v: 255 if v < 128 else 0).getbbox()
    assert top > pixmap.height - 40 and abs((left + right) / 2 - pixmap.width / 2) < 3
    assert right - left > bottom - top


def test_watermark_and_numbers():
    assert "DRAFT" in read(run("watermark", ("d.pdf", pdf(1)), text="DRAFT"))[0].get_text()
    doc = read(run("page-numbers", ("d.pdf", pdf(3)), style="n_of_total", skip_first=True))
    assert "/ 2" not in doc[0].get_text() and "1 / 2" in doc[1].get_text()


def test_protect_and_unlock():
    locked = run("protect", ("d.pdf", pdf()), password="pa55").content
    assert pymupdf.open(stream=locked, filetype="pdf").needs_pass
    assert "password" in run("compress", ("d.pdf", locked), status=422).json()["detail"]
    run("unlock", ("d.pdf", locked), password="nope", status=422)
    assert not read(run("unlock", ("d.pdf", locked), password="pa55")).needs_pass


def test_images_both_ways():
    doc = read(run("image-to-pdf", ("a.jpg", image("JPEG")), ("b.png", image()), size="fit", margin="none"))
    assert doc.page_count == 2 and abs(doc[0].rect.width / doc[0].rect.height - 4 / 3) < 0.01
    assert names(run("pdf-to-image", ("d.pdf", pdf(2)), format="png")) == ["d-1.png", "d-2.png"]
    single = run("pdf-to-image", ("d.pdf", pdf(1)), format="jpg", dpi=72)
    assert Image.open(io.BytesIO(single.content)).format == "JPEG"


def test_pdf_to_word():
    out = Document(io.BytesIO(run("pdf-to-word", ("d.pdf", pdf(2))).content))
    assert "Secret code 4471" in "\n".join(p.text for p in out.paragraphs)


@pytest.mark.parametrize("crop", [False, True])
def test_pdf_to_powerpoint(crop):
    deck = Presentation(io.BytesIO(run("pdf-to-powerpoint", ("d.pdf", pdf(2, crop=crop))).content))
    text = " ".join(s.text_frame.text for s in deck.slides[1].shapes if s.has_text_frame)
    assert len(deck.slides) == 2 and "Page 2" in text and "Keep this line" in text


def test_pdf_to_excel():
    doc = pymupdf.open()
    page = doc.new_page()
    rows = [["Item", "Code", "Total"], ["Paper", "00412", "1,250.50"], ["=1+1", "7", "30"]]
    for r, row in enumerate(rows):
        for c, value in enumerate(row):
            cell = pymupdf.Rect(72 + c * 120, 72 + r * 24, 192 + c * 120, 96 + r * 24)
            page.draw_rect(cell)
            page.insert_text((cell.x0 + 6, cell.y1 - 8), value)
    sheet = load_workbook(io.BytesIO(run("pdf-to-excel", ("d.pdf", doc.tobytes())).content)).active
    assert [[c.value for c in row] for row in sheet] == [["Item", "Code", "Total"], ["Paper", "00412", 1250.5], ["=1+1", 7, 30]]
    assert sheet["A3"].data_type == "s"


@needs_office
def test_office_to_pdf():
    word, sheet, deck = io.BytesIO(), io.BytesIO(), io.BytesIO()
    d = Document(); d.add_paragraph("Hello from Word"); d.save(word)
    w = Workbook(); w.active["A1"] = "Hello from Excel"; w.save(sheet)
    p = Presentation(); p.slides.add_slide(p.slide_layouts[0]).shapes.title.text = "Hello from Slides"; p.save(deck)
    assert "Word" in read(run("word-to-pdf", ("a b é.docx", word.getvalue())))[0].get_text()
    assert "Excel" in read(run("excel-to-pdf", ("a.xlsx", sheet.getvalue())))[0].get_text()
    assert "Slides" in read(run("powerpoint-to-pdf", ("a.pptx", deck.getvalue())))[0].get_text()


def test_bad_input_is_explained():
    assert "could not be read" in run("compress", ("x.pdf", b"not a pdf"), status=422).json()["detail"]
    run("compress", ("x.exe", b"hi"), status=422)
    run("compress", ("d.pdf", pdf()), level="extreme", status=422)
    run("nothing", ("d.pdf", pdf()), status=404)


def test_messages_are_indonesian_by_default():
    response = TestClient(app).post("/api/tools/compress", files={"files": ("x.pdf", b"no")})
    assert "tidak bisa dibaca" in response.json()["detail"]


def test_every_message_is_translated():
    source = "".join(p.read_text() for p in Path("suka").glob("*.py") if p.name != "i18n.py")
    used = set(re.findall(r'\bt\(\s*"([^"]+)"', source)) | {convert.SCAN_NOTE}
    assert used == set(i18n.ID)
    for english, indonesian in i18n.ID.items():
        assert set(re.findall(r"{\w+}", english)) == set(re.findall(r"{\w+}", indonesian))


@pytest.mark.parametrize("tool", ["pdf-to-word", "pdf-to-image", "pdf-to-powerpoint", "watermark"])
def test_progress_moves_page_by_page(tool, monkeypatch):
    seen = []
    report = progress.report

    def spy(done, total):
        report(done, total)
        seen.append(progress.read("job1"))

    monkeypatch.setattr(convert, "report", spy)
    monkeypatch.setattr(edit, "report", spy)
    client.post(f"/api/tools/{tool}", files={"files": ("d.pdf", pdf(4))}, data={"job": "job1"})
    assert seen == sorted(seen) and len(set(seen)) >= 4 and 0 < seen[-1] < 1
    assert client.get("/api/progress/job1").json() == {"part": None}


def test_files_stay_in_memory_and_are_removed():
    folder = Path(tempfile.gettempdir())
    assert memory._filesystem(folder) in memory.RAM_TYPES
    run("compress", ("d.pdf", pdf()))
    run("compress", ("d.pdf", b"broken"), status=422)
    assert not [p for p in folder.iterdir() if p.name.startswith("job-")]


def test_refuses_to_start_on_a_disk(monkeypatch):
    monkeypatch.setenv("SUKA_RAM_DIR", "/usr")
    with pytest.raises(RuntimeError):
        memory.use_ram_only()
