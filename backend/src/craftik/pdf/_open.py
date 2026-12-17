# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
import pymupdf

from craftik.pdf import PdfOperationError


def open_pdf(pdf: bytes, *, allow_encrypted: bool = False) -> pymupdf.Document:
    try:
        doc = pymupdf.open("pdf", pdf)
    except Exception as error:
        raise PdfOperationError("bad_pdf") from error
    if not doc.is_pdf or doc.page_count == 0:
        raise PdfOperationError("bad_pdf")
    if doc.needs_pass and not allow_encrypted:
        raise PdfOperationError("pdf_encrypted")
    return doc
