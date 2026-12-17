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


def legacy_doc(text: str, codepage: str) -> pymupdf.Document:
    """Old exports (1C, Delphi): text bytes in a codepage, simple font without ToUnicode."""
    import io

    import pikepdf

    pdf = pikepdf.new()
    font = pdf.make_indirect(
        pikepdf.Dictionary(
            Type=pikepdf.Name.Font,
            Subtype=pikepdf.Name.Type1,
            BaseFont=pikepdf.Name.Helvetica,
            Encoding=pikepdf.Name.WinAnsiEncoding,
        )
    )
    content = b"BT /F1 12 Tf 72 700 Td (" + text.encode(codepage) + b") Tj ET"
    page = pikepdf.Dictionary(
        Type=pikepdf.Name.Page,
        MediaBox=[0, 0, 595, 842],
        Resources=pikepdf.Dictionary(Font=pikepdf.Dictionary(F1=font)),
        Contents=pdf.make_stream(content),
    )
    pdf.pages.append(pikepdf.Page(page))
    out = io.BytesIO()
    pdf.save(out)
    return pymupdf.open("pdf", out.getvalue())


@pytest.fixture
def legacy_cp1251_doc() -> pymupdf.Document:
    return legacy_doc("Дата 16.12.2026", "cp1251")


@pytest.fixture
def duplicated_text_pdf() -> bytes:
    """The same line drawn twice at the same place (fill + stroke pass, fake bold)."""
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_font(fontname="lib", fontfile=str(FONTS / "LiberationSans-Regular.ttf"))
    for _ in range(2):
        page.insert_text((72, 100), "Дата 16.12.2026 года", fontname="lib", fontsize=12)
    return bytes(doc.tobytes())


@pytest.fixture
def three_pages_pdf() -> bytes:
    """Pages say "Page 1".."Page 3"; page 2 is already rotated by 90 degrees."""
    doc = pymupdf.open()
    for n in range(1, 4):
        doc.new_page().insert_text((72, 100), f"Page {n}", fontsize=24)
    doc[1].set_rotation(90)
    return bytes(doc.tobytes())
