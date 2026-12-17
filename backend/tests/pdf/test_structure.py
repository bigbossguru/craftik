# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
import pymupdf

from craftik.pdf.structure import page_spans


def test_word_spans_have_font_and_position(word_doc: pymupdf.Document) -> None:
    spans = page_spans(word_doc[0])
    dated = next(s for s in spans if "16.12.2026" in s.text)
    assert dated.editable
    assert "TimesNewRoman" in dated.font
    assert round(dated.size) == 12
    assert dated.color == "#000000"
    assert len(dated.char_x) == len(dated.text)
    assert dated.bbox[0] < dated.char_x[-1][1] <= dated.bbox[2] + 0.5


def test_scan_has_no_spans(scan_doc: pymupdf.Document) -> None:
    assert page_spans(scan_doc[0]) == []


def test_text_without_unicode_map_not_editable(no_unicode_doc: pymupdf.Document) -> None:
    spans = page_spans(no_unicode_doc[0])
    assert spans
    assert all(not s.editable and s.reason == "no_unicode" for s in spans)


def test_legacy_cp1251_without_unicode_map_not_editable(
    legacy_cp1251_doc: pymupdf.Document,
) -> None:
    spans = page_spans(legacy_cp1251_doc[0])
    assert spans
    assert all(not s.editable and s.reason == "no_unicode" for s in spans)


def test_legacy_czech_cp1250_not_editable_but_french_is() -> None:
    from .conftest import legacy_doc

    czech = page_spans(legacy_doc("Účetní doklad: částka 1 234,56 Kč", "cp1250")[0])
    assert czech and all(s.reason == "no_unicode" for s in czech)
    french = page_spans(legacy_doc("Très bien, déjà été où", "cp1252")[0])
    assert french and all(s.editable for s in french)
