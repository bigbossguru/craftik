# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
from pathlib import Path

import pymupdf
import pytest

CORPUS = Path(__file__).parents[1] / "corpus" / "synthetic"
FONTS = Path(__file__).parents[2] / "fonts"


@pytest.fixture
def word_doc() -> pymupdf.Document:
    return pymupdf.open(CORPUS / "word-00-contract-times-new-roman-12.pdf")


@pytest.fixture
def scan_doc() -> pymupdf.Document:
    return pymupdf.open(CORPUS / "scan-00.pdf")


@pytest.fixture
def no_unicode_doc() -> pymupdf.Document:
    """Text whose font lost its ToUnicode map: extraction returns garbage."""
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_font(fontname="lib", fontfile=str(FONTS / "LiberationSans-Regular.ttf"))
    page.insert_text((72, 100), "Дата 16.12.2026", fontname="lib", fontsize=12)
    doc = pymupdf.open("pdf", doc.tobytes())
    for xref, *_ in doc[0].get_fonts():
        doc.xref_set_key(xref, "ToUnicode", "null")
    return pymupdf.open("pdf", doc.tobytes())
