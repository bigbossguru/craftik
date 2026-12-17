# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
import pymupdf
import pytest

from craftik.pdf import PdfOperationError
from craftik.pdf.protect import protect, unlock


def test_protect_then_unlock_roundtrip(three_pages_pdf: bytes) -> None:
    locked = protect(three_pages_pdf, "секрет 1", allow_print=False, allow_copy=True)
    doc = pymupdf.open("pdf", locked)
    assert doc.needs_pass
    assert doc.authenticate("секрет 1")
    assert not doc.permissions & pymupdf.PDF_PERM_PRINT
    assert doc.permissions & pymupdf.PDF_PERM_COPY
    opened = pymupdf.open("pdf", unlock(locked, "секрет 1"))
    assert not opened.needs_pass
    assert opened[0].get_text().strip() == "Page 1"


def test_unlock_wrong_password(three_pages_pdf: bytes) -> None:
    locked = protect(three_pages_pdf, "1234", allow_print=True, allow_copy=True)
    with pytest.raises(PdfOperationError) as error:
        unlock(locked, "4321")
    assert error.value.code == "wrong_password"


def test_unlock_not_encrypted(three_pages_pdf: bytes) -> None:
    with pytest.raises(PdfOperationError) as error:
        unlock(three_pages_pdf, "1234")
    assert error.value.code == "not_encrypted"
