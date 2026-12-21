import io
import os

import pymupdf
from PIL import Image

from app.models.presentation import FigureInfo
from app.services.presentation import docparser


def make_pdf(pages: int) -> bytes:
    doc = pymupdf.open()
    for _ in range(pages):
        page = doc.new_page(width=595, height=842)
        buf = io.BytesIO()
        Image.frombytes("RGB", (300, 200), os.urandom(300 * 200 * 3)).save(buf, format="PNG")
        page.insert_image(pymupdf.Rect(50, 100, 350, 300), stream=buf.getvalue())
    return doc.tobytes()


class FakeTextbook:
    def __init__(self, data: bytes):
        self.data = data

    async def seek(self, _pos):
        return 0

    async def read(self):
        return self.data


class FakeStorage:
    def __init__(self):
        self.files = {}

    def path(self, *parts):
        return "/".join(parts)

    async def exists(self, path):
        return path in self.files

    async def write_bytes(self, path, data):
        self.files[path] = data


def fake_caption(monkeypatch):
    async def caption(_data, figure_path, _page_text, _sem):
        return FigureInfo(path=figure_path, caption="c", context="x")

    monkeypatch.setattr(docparser, "_caption", caption)


def test_batched_extraction_matches_whole_document():
    pdf = make_pdf(6)
    whole = docparser._extract_figures(pdf, 0, 6)
    batched = [f for start in range(0, 6, 2) for f in docparser._extract_figures(pdf, start, start + 2)]
    assert len(whole) == 6
    assert [c for _, c in batched] == [c for _, c in whole]


async def test_read_figures_processes_every_batch(monkeypatch):
    fake_caption(monkeypatch)
    monkeypatch.setattr(docparser, "PAGES_PER_BATCH", 2)
    storage = FakeStorage()
    figures = await docparser._actually_read_figures(storage, FakeTextbook(make_pdf(5)), "figs", 3)
    assert len(figures) == 5
    assert len(storage.files) == 5


async def test_read_figures_stops_at_max_figures(monkeypatch):
    fake_caption(monkeypatch)
    monkeypatch.setattr(docparser, "PAGES_PER_BATCH", 2)
    figures = await docparser._actually_read_figures(FakeStorage(), FakeTextbook(make_pdf(8)), "figs", 3, max_figures=3)
    assert len(figures) == 3


async def test_read_figures_returns_nothing_for_invalid_pdf(monkeypatch):
    fake_caption(monkeypatch)
    assert await docparser._actually_read_figures(FakeStorage(), FakeTextbook(b"not a pdf"), "figs", 3) == []
