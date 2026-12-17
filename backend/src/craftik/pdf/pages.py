# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Delete, rotate and reorder pages."""

from craftik.pdf import PdfOperationError
from craftik.pdf._open import open_pdf


def edit_pages(pdf: bytes, pages: list[tuple[int, int]]) -> bytes:
    """Build the document from `pages`: (index of an original page, extra rotation) in the
    wanted order. Pages not listed are deleted; rotation adds to the page's current one."""
    if not pages:
        raise PdfOperationError("no_pages_left")
    doc = open_pdf(pdf)
    indices = [index for index, _ in pages]
    if (
        len(set(indices)) != len(indices)
        or any(not 0 <= index < doc.page_count for index in indices)
        or any(rotate % 90 for _, rotate in pages)
    ):
        raise PdfOperationError("bad_request")
    doc.select(indices)
    for number, (_, rotate) in enumerate(pages):
        page = doc[number]
        page.set_rotation((page.rotation + rotate) % 360)
    out: bytes = doc.tobytes(garbage=3, deflate=True)
    return out
