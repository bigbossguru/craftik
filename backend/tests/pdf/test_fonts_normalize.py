# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Font substitution stays local: the rest of the document is not rewritten."""

import pymupdf

from craftik.pdf.editor import ReplaceText, apply_ops
from craftik.pdf.structure import page_spans

from .conftest import CORPUS
from .test_editor import WORD, _at, _text


def _font_names(pdf: bytes) -> set[str]:
    doc = pymupdf.open("pdf", pdf)
    names: set[str] = set()
    for i in range(doc.page_count):
        for span in page_spans(doc[i]):
            if span.editable:
                names.add(span.font)
    return names


def test_cyrillic_substitute_does_not_rewrite_whole_document() -> None:
    """Missing glyphs use a substitute font only for the edit, not for every span."""
    x, y = _at(WORD, "Иванова")
    out, results = apply_ops(
        WORD, [ReplaceText(page=0, x=x, y=y, old="Иванова", text="Жукова")], {}
    )
    assert results[0].ok
    assert results[0].font_substituted
    assert "Жукова" in _text(out)
    fonts = _font_names(out)
    assert any("Times" in n or "times" in n.lower() for n in fonts)
    assert any("Liberation" in n for n in fonts)


def test_replace_keeping_embedded_has_no_substitute() -> None:
    pdf = (CORPUS / "chromium-00-arial.pdf").read_bytes()
    x, y = _at(pdf, "16.12.2026")
    out, results = apply_ops(
        pdf, [ReplaceText(page=0, x=x, y=y, old="16.12.2026", text="17.12.2026")], {}
    )
    assert results[0].ok
    assert not results[0].font_substituted
    assert "17.12.2026" in _text(out)
