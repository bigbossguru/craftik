# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Put a password on a PDF or take it off with the password the user knows."""

import secrets

import pymupdf

from craftik.pdf import PdfOperationError
from craftik.pdf._open import check_pages, open_pdf


def protect(pdf: bytes, password: str, *, allow_print: bool, allow_copy: bool) -> bytes:
    """AES-256 with `password` to open. The owner password is random and discarded, so the
    print / copy restrictions cannot be lifted by opening the file with the user password."""
    doc = open_pdf(pdf)
    permissions = pymupdf.PDF_PERM_ACCESSIBILITY | pymupdf.PDF_PERM_FORM
    if allow_print:
        permissions |= pymupdf.PDF_PERM_PRINT | pymupdf.PDF_PERM_PRINT_HQ
    if allow_copy:
        permissions |= pymupdf.PDF_PERM_COPY
    out: bytes = doc.tobytes(
        garbage=3,
        deflate=True,
        encryption=pymupdf.PDF_ENCRYPT_AES_256,
        owner_pw=secrets.token_urlsafe(24),
        user_pw=password,
        permissions=permissions,
    )
    return out


def unlock(pdf: bytes, password: str) -> bytes:
    doc = open_pdf(pdf, allow_encrypted=True)
    if not doc.needs_pass:
        raise PdfOperationError("not_encrypted")
    if not doc.authenticate(password):
        raise PdfOperationError("wrong_password")
    check_pages(doc)
    out: bytes = doc.tobytes(garbage=3, deflate=True, encryption=pymupdf.PDF_ENCRYPT_NONE)
    return out
