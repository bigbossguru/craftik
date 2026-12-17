# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
import pymupdf

from craftik.pdf import PdfOperationError

MAX_PAGES = 500
"""Longer documents are refused (docs/FEATURES.md 7.9): every tool works page by page."""


def check_pages(doc: pymupdf.Document) -> None:
    if doc.page_count > MAX_PAGES:
        raise PdfOperationError("too_many_pages")


def open_pdf(pdf: bytes, *, allow_encrypted: bool = False) -> pymupdf.Document:
    try:
        doc = pymupdf.open("pdf", pdf)
    except Exception as error:
        raise PdfOperationError("bad_pdf") from error
    if not doc.is_pdf or doc.page_count == 0:
        raise PdfOperationError("bad_pdf")
    if doc.needs_pass and not allow_encrypted:
        raise PdfOperationError("pdf_encrypted")
    if not doc.needs_pass:  # an encrypted file is counted once it is opened (see unlock)
        check_pages(doc)
    return doc
