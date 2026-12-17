# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
import pymupdf
import pytest

from craftik.pdf import PdfOperationError, result_name
from craftik.pdf.pages import edit_pages
from craftik.pdf.protect import protect


def _pages(pdf: bytes) -> list[tuple[str, int]]:
    doc = pymupdf.open("pdf", pdf)
    return [(doc[n].get_text().strip(), doc[n].rotation) for n in range(doc.page_count)]


def test_reorder_rotate_and_delete(three_pages_pdf: bytes) -> None:
    out = edit_pages(three_pages_pdf, [(2, 0), (1, 90), (0, 270)])
    assert _pages(out) == [("Page 3", 0), ("Page 2", 180), ("Page 1", 270)]
    assert _pages(edit_pages(three_pages_pdf, [(2, 0), (0, 0)])) == [("Page 3", 0), ("Page 1", 0)]


def test_delete_all_pages_rejected(three_pages_pdf: bytes) -> None:
    with pytest.raises(PdfOperationError) as error:
        edit_pages(three_pages_pdf, [])
    assert error.value.code == "no_pages_left"


@pytest.mark.parametrize("pages", [[(3, 0)], [(0, 0), (0, 0)], [(0, 45)]])
def test_bad_request(three_pages_pdf: bytes, pages: list[tuple[int, int]]) -> None:
    with pytest.raises(PdfOperationError) as error:
        edit_pages(three_pages_pdf, pages)
    assert error.value.code == "bad_request"


def test_encrypted_input_rejected(three_pages_pdf: bytes) -> None:
    locked = protect(three_pages_pdf, "1234", allow_print=True, allow_copy=True)
    with pytest.raises(PdfOperationError) as error:
        edit_pages(locked, [(0, 0)])
    assert error.value.code == "pdf_encrypted"


def test_result_name() -> None:
    assert result_name("Договор.pdf", "_edited") == "Договор_edited.pdf"
    assert result_name("Договор_edited.pdf", "_edited") == "Договор_edited.pdf"
    assert result_name("scan", "_protected") == "scan_protected.pdf"
