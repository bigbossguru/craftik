# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
import numpy as np
import pymupdf

from craftik.imaging.a4 import A4Settings, build_pdf

from .conftest import page_image


def _pages(pdf: bytes) -> list[pymupdf.Page]:
    doc = pymupdf.open("pdf", pdf)
    return [doc[n] for n in range(doc.page_count)]


def test_pages_are_a4() -> None:
    pages = _pages(build_pdf([page_image(), page_image()], A4Settings()))
    assert [(round(p.rect.width), round(p.rect.height)) for p in pages] == [(595, 842)] * 2


def test_auto_orientation_turns_landscape_photo() -> None:
    wide = np.full((600, 1000, 3), 200, np.uint8)
    page = _pages(build_pdf([wide], A4Settings(orientation="auto")))[0]
    assert (round(page.rect.width), round(page.rect.height)) == (842, 595)


def test_fit_keeps_margins() -> None:
    page = _pages(build_pdf([page_image()], A4Settings(fit="fit", margins="normal")))[0]
    x0, y0, x1, y1 = page.get_image_info()[0]["bbox"]
    assert x0 >= 35.9 and y0 >= 35.9 and x1 <= 595 - 35.9 and y1 <= 842 - 35.9


def test_small_is_smaller() -> None:
    images = [page_image(150)]
    normal = build_pdf(images, A4Settings(size="normal", dpi=300))
    small = build_pdf(images, A4Settings(size="small", dpi=300))
    assert len(small) < 0.8 * len(normal)
