# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
import pymupdf

from craftik.pdf.edit import patch_area, replace_text
from craftik.pdf.structure import page_spans

from .conftest import CORPUS


def _target(pdf: bytes, needle: str) -> tuple[str, int, int]:
    span = next(s for s in page_spans(pymupdf.open("pdf", pdf)[0]) if needle in s.text)
    start = span.text.index(needle)
    return span.id, start, start + len(needle)


def _text(pdf: bytes) -> str:
    """Page text with whitespace normalised (inserted spaces extract as U+00A0)."""
    return " ".join(pymupdf.open("pdf", pdf)[0].get_text().split())


def test_replace_date_keeps_embedded_font() -> None:
    pdf = (CORPUS / "chromium-00-arial.pdf").read_bytes()
    span_id, start, end = _target(pdf, "16.12.2026")
    out, result = replace_text(pdf, 0, span_id, start, end, "17.12.2026")
    assert result.ok, result.error
    assert not result.font_substituted
    assert "17.12.2026" in _text(out)


def test_cyrillic_missing_from_subset_uses_substitute_font() -> None:
    pdf = (CORPUS / "word-00-contract-times-new-roman-12.pdf").read_bytes()
    span_id, start, end = _target(pdf, "Иванова")
    out, result = replace_text(pdf, 0, span_id, start, end, "Жукова")
    assert result.ok, result.error
    assert result.font_substituted
    assert "Жукова" in _text(out)


def test_longer_text_at_end_of_span_warns_too_long() -> None:
    """Date is its own span in this Chromium PDF — nothing to reflow, warn the UI."""
    pdf = (CORPUS / "chromium-00-arial.pdf").read_bytes()
    span_id, start, end = _target(pdf, "16.12.2026")
    out, result = replace_text(pdf, 0, span_id, start, end, "16 декабря 2026 г.")
    assert result.ok, result.error
    assert result.warning == "too_long" or result.compressed > 0
    assert "16 декабря 2026 г." in _text(out)


def test_wider_edit_at_end_of_span_warns_too_long() -> None:
    """No same-span tail (next run is a different style): warn instead of silent overlap."""
    import pytest

    from craftik.settings import load_settings

    font_path = load_settings().fonts_dir / "DejaVuSans-Regular.ttf"
    bold_path = load_settings().fonts_dir / "DejaVuSans-Bold.ttf"
    if not font_path.exists() or not bold_path.exists():
        pytest.skip("DejaVu fonts not fetched")
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_font(fontname="dj", fontfile=str(font_path))
    page.insert_font(fontname="djb", fontfile=str(bold_path))
    page.insert_text((72, 100), "Celnici ", fontname="dj", fontsize=12)
    # Bold run starts where the regular word would end — a second span on the line.
    page.insert_text((72 + 48, 100), "1031/4", fontname="djb", fontsize=12)
    pdf = bytes(doc.tobytes())
    span_id, start, end = _target(pdf, "Celnici")
    out, result = replace_text(pdf, 0, span_id, start, end, "Целниковская")
    assert result.ok, result.error
    assert result.warning == "too_long"
    assert "Целниковская" in _text(out)


def test_wider_cyrillic_word_reflows_rest_of_line_without_squash() -> None:
    """Latin→Cyrillic mid-line: keep natural width and rewrite the tail, do not squash glyphs."""
    import pytest

    from craftik.settings import load_settings

    font_path = load_settings().fonts_dir / "DejaVuSans-Regular.ttf"
    if not font_path.exists():
        pytest.skip("DejaVu fonts not fetched")
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_font(fontname="dj", fontfile=str(font_path))
    page.insert_text((72, 100), "Celnici 1031/4", fontname="dj", fontsize=12)
    pdf = bytes(doc.tobytes())
    span_id, start, end = _target(pdf, "Celnici")
    out, result = replace_text(pdf, 0, span_id, start, end, "Целници")
    assert result.ok, result.error
    assert result.compressed <= 0.05
    assert "Целници 1031/4" in _text(out)
    drawn = next(s for s in page_spans(pymupdf.open("pdf", out)[0]) if s.text.startswith("Целниц"))
    # Wider Cyrillic gets an extra space before the following digits (raw span keeps both).
    assert "Целници  1031" in drawn.text.replace("\u00a0", " ")
    face = pymupdf.Font(fontfile=str(font_path))
    natural = face.text_length("Целници", fontsize=12)
    word_w = drawn.char_x[len("Целници") - 1][1] - drawn.char_x[0][0]
    assert word_w >= natural * 0.95 - 0.2


def test_patch_on_scan() -> None:
    pdf = (CORPUS / "scan-00.pdf").read_bytes()
    out, result = patch_area(pdf, 0, (258, 97, 316, 113), "17.12.2026")
    assert result.ok, result.error
    assert "17.12.2026" in _text(out)


def test_text_after_edit_keeps_its_position() -> None:
    """Word writes a whole line in one TJ: removing glyphs must not shift the rest."""
    pdf = (CORPUS / "word-00-contract-times-new-roman-12.pdf").read_bytes()
    span_id, start, end = _target(pdf, "Иванова")
    before = next(s for s in page_spans(pymupdf.open("pdf", pdf)[0]) if s.id == span_id)
    x_next = before.char_x[end + 1][0]  # "И" of "Ивана" after the space
    out, result = replace_text(pdf, 0, span_id, start, end, "Жукова")
    assert result.ok, result.error
    after = next(s for s in page_spans(pymupdf.open("pdf", out)[0]) if "Ивана Иван" in s.text)
    k = after.text.index("Ивана Иван")
    assert abs(after.char_x[k][0] - x_next) < 0.1


def test_edit_after_graphics_state_restore() -> None:
    """Text state set inside q...Q (Word sets Tc there) must not leak into later lines."""
    pdf = (CORPUS / "word-00-contract-times-new-roman-12.pdf").read_bytes()
    span_id, start, end = _target(pdf, "15.01.2027")
    out, result = replace_text(pdf, 0, span_id, start, end, "16.01.2027")
    assert result.ok, result.error
    assert "16.01.2027" in _text(out)


def test_duplicated_text_is_not_half_replaced(duplicated_text_pdf: bytes) -> None:
    span_id, start, end = _target(duplicated_text_pdf, "16.12.2026")
    out, result = replace_text(duplicated_text_pdf, 0, span_id, start, end, "17.12.2026")
    assert not result.ok or "16.12.2026" not in _text(out)


def test_patch_removes_text_under_it() -> None:
    pdf = (CORPUS / "word-00-contract-times-new-roman-12.pdf").read_bytes()
    out, result = patch_area(pdf, 0, (258, 97, 316, 113), "17.12.2026")
    assert result.ok, result.error
    assert "16.12.2026" not in _text(out)
    assert "17.12.2026" in _text(out)


def test_stale_target_is_rejected() -> None:
    pdf = (CORPUS / "chromium-00-arial.pdf").read_bytes()
    span_id, start, end = _target(pdf, "16.12.2026")
    out, result = replace_text(pdf, 0, span_id, start, end, "17.12.2026", expected="01.01.2000")
    assert result.error == "stale_target"
    assert out == pdf


def test_malformed_font_widths_do_not_raise() -> None:
    import io

    import pikepdf

    pdf = (CORPUS / "chromium-00-arial.pdf").read_bytes()
    with pikepdf.open(io.BytesIO(pdf)) as doc:
        for font in doc.pages[0].Resources.Font.values():
            if font.Subtype == pikepdf.Name.Type0:
                font.DescendantFonts[0].W = pikepdf.Array([1])
        buf = io.BytesIO()
        doc.save(buf)
    broken = buf.getvalue()
    span_id, start, end = _target(broken, "16.12.2026")
    _, result = replace_text(broken, 0, span_id, start, end, "17.12.2026")
    assert result.ok or result.error is not None
