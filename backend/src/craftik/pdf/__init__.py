"""PDF processing. Functions take and return PDF bytes and raise PdfOperationError with a
machine-readable code the API and the interface understand."""

from pathlib import PurePath


class PdfOperationError(Exception):
    """codes: pdf_encrypted, wrong_password, not_encrypted, no_pages_left, bad_pdf, bad_request"""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def result_name(name: str, suffix: str) -> str:
    """'Договор.pdf' + '_edited' -> 'Договор_edited.pdf'; the suffix is never doubled."""
    stem = PurePath(name).stem if name.lower().endswith(".pdf") else name
    if not stem.endswith(suffix):
        stem += suffix
    return f"{stem}.pdf"
