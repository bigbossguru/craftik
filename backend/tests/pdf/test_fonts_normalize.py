# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Document-wide font normalization when an edit cannot reuse the embedded subset."""

import pymupdf

from craftik.pdf.editor import AddText, ReplaceText, apply_ops
from craftik.pdf.normalize import normalize_document_fonts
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


def test_normalize_rewrites_editable_spans_to_one_family() -> None:
    pdf = (CORPUS / "word-00-contract-times-new-roman-12.pdf").read_bytes()
    before = _font_names(pdf)
    assert any("Times" in n or "times" in n.lower() for n in before)

    out, result = normalize_document_fonts(pdf, "LiberationSerif")
    assert result.ok, result.error
    assert result.rewritten > 0
    after = _font_names(out)
    assert after
    assert all("LiberationSerif" in n or "Liberation" in n for n in after)
    assert "ДОГОВОР" in _text(out) or "Договор" in _text(out) or "договор" in _text(out).lower()


def test_replace_keeping_embedded_does_not_normalize() -> None:
    pdf = (CORPUS / "chromium-00-arial.pdf").read_bytes()
    x, y = _at(pdf, "16.12.2026")
    out, batch = apply_ops(
        pdf, [ReplaceText(page=0, x=x, y=y, old="16.12.2026", text="17.12.2026")], {}
    )
    assert batch[0].ok
    assert not batch[0].font_substituted
    assert not batch.fonts_normalized
    assert "17.12.2026" in _text(out)


def test_cyrillic_substitute_normalizes_whole_document() -> None:
    x, y = _at(WORD, "Иванова")
    out, batch = apply_ops(WORD, [ReplaceText(page=0, x=x, y=y, old="Иванова", text="Жукова")], {})
    assert batch[0].ok
    assert batch[0].font_substituted
    assert batch.fonts_normalized
    assert "Жукова" in _text(out)
    after = _font_names(out)
    assert after
    assert all("Liberation" in n for n in after)


def test_add_text_alone_does_not_normalize() -> None:
    out, batch = apply_ops(
        WORD, [AddText(page=0, x=72, y=60, text="Согласовано", size=14, font="serif")], {}
    )
    assert batch[0].ok
    assert not batch.fonts_normalized
    assert "Согласовано" in _text(out)
    assert any("Times" in n or "times" in n.lower() for n in _font_names(out))
