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


def test_dejavu_cyrillic_edit_uses_dejavu_not_liberation_serif() -> None:
    """Subset DejaVuSans (MuPDF often flags it serif) must fall back to full DejaVu, not Serif."""
    import pytest

    from craftik.settings import load_settings

    font = load_settings().fonts_dir / "DejaVuSans-Regular.ttf"
    if not font.exists():
        pytest.skip("DejaVu fonts not fetched")
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_font(fontname="dj", fontfile=str(font))
    # Latin-only draw → subset without Cyrillic glyphs (same situation as real PDFs).
    page.insert_text((72, 100), "V Celnici 1031/4", fontname="dj", fontsize=12)
    data = bytes(doc.tobytes())
    span = next(s for s in page_spans(pymupdf.open("pdf", data)[0]) if "V Celnici" in s.text)
    assert "DejaVu" in span.font
    x, y = _at(data, "V Celnici")
    out, results = apply_ops(
        data, [ReplaceText(page=0, x=x, y=y, old="V Celnici", text="В Целници")], {}
    )
    assert results[0].ok and results[0].font_substituted, results
    edited = [s for s in page_spans(pymupdf.open("pdf", out)[0]) if "Целниц" in s.text]
    assert edited
    assert all("DejaVu" in s.font for s in edited)
    assert all("Liberation" not in s.font for s in edited)


def test_two_wider_edits_on_same_line_both_apply() -> None:
    """Reflow after the first wider word must not block a later word on that line."""
    import pytest

    from craftik.settings import load_settings

    font_path = load_settings().fonts_dir / "DejaVuSans-Regular.ttf"
    if not font_path.exists():
        pytest.skip("DejaVu fonts not fetched")
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_font(fontname="dj", fontfile=str(font_path))
    page.insert_text((72, 100), "Celnici 1031 Praha", fontname="dj", fontsize=12)
    pdf = bytes(doc.tobytes())
    cx, cy = _at(pdf, "Celnici")
    px, py = _at(pdf, "Praha")
    out, results = apply_ops(
        pdf,
        [
            ReplaceText(page=0, x=cx, y=cy, old="Celnici", text="Целници"),
            ReplaceText(page=0, x=px, y=py, old="Praha", text="Прага"),
        ],
        {},
    )
    assert [r.ok for r in results] == [True, True], results
    text = _text(out)
    assert "Целници" in text and "1031" in text and "Прага" in text
    raw = next(s.text for s in page_spans(pymupdf.open("pdf", out)[0]) if "Целниц" in s.text)
    assert "Целници  1031" in raw.replace("\u00a0", " ")


def test_three_edits_on_address_line_all_apply_after_reflow() -> None:
    """Old X of a later word must not match a digit left behind after reflow."""
    import pytest

    from craftik.pdf.analyze import analyze
    from craftik.settings import load_settings

    font_path = load_settings().fonts_dir / "DejaVuSans-Regular.ttf"
    if not font_path.exists():
        pytest.skip("DejaVu fonts not fetched")
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_font(fontname="dj", fontfile=str(font_path))
    page.insert_text((72, 100), "V Celnici 1031/4, 110 00 Praha 1", fontname="dj", fontsize=12)
    pdf = bytes(doc.tobytes())
    aspan = next(s for s in analyze(pdf).pages[0].spans if "V Celnici" in s.text)
    ops = [
        ReplaceText(page=0, x=aspan.char_x[aspan.text.index(old)], y=aspan.y, old=old, text=new)
        for old, new in [("V", "В"), ("Celnici", "Целници"), ("Praha", "Прага")]
    ]
    out, results = apply_ops(pdf, ops, {})
    assert [r.ok for r in results] == [True, True, True], results
    assert "В" in _text(out) and "Целници" in _text(out) and "Прага" in _text(out)


def test_later_edit_targets_second_repeated_token_after_reflow() -> None:
    """Reflow must not make a later op rewrite the wrong copy of a repeated value."""
    import pytest

    from craftik.pdf.analyze import analyze
    from craftik.settings import load_settings

    font_path = load_settings().fonts_dir / "DejaVuSans-Regular.ttf"
    if not font_path.exists():
        pytest.skip("DejaVu fonts not fetched")
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_font(fontname="dj", fontfile=str(font_path))
    page.insert_text((72, 100), "Celnici 000 000", fontname="dj", fontsize=12)
    pdf = bytes(doc.tobytes())
    aspan = next(s for s in analyze(pdf).pages[0].spans if "Celnici" in s.text)
    first_000 = aspan.text.index("000")
    second_000 = aspan.text.index("000", first_000 + 1)
    ops = [
        ReplaceText(
            page=0,
            x=aspan.char_x[aspan.text.index("Celnici")],
            y=aspan.y,
            old="Celnici",
            text="Целниковская",
        ),
        ReplaceText(page=0, x=aspan.char_x[second_000], y=aspan.y, old="000", text="111"),
    ]
    out, results = apply_ops(pdf, ops, {})
    assert [r.ok for r in results] == [True, True], results
    assert "Целниковская" in _text(out)
    assert "000 111" in _text(out) or "000\xa0111" in pymupdf.open("pdf", out)[0].get_text()


def test_replace_keeping_embedded_has_no_substitute() -> None:
    pdf = (CORPUS / "chromium-00-arial.pdf").read_bytes()
    x, y = _at(pdf, "16.12.2026")
    out, results = apply_ops(
        pdf, [ReplaceText(page=0, x=x, y=y, old="16.12.2026", text="17.12.2026")], {}
    )
    assert results[0].ok
    assert not results[0].font_substituted
    assert "17.12.2026" in _text(out)
