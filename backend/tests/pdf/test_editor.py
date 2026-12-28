# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
from pathlib import Path

import pymupdf

from craftik.pdf.analyze import analyze
from craftik.pdf.editor import AddImage, AddText, AnyOp, DeleteImage, ReplaceText, apply_ops

from .conftest import CORPUS

WORD = (CORPUS / "word-00-contract-times-new-roman-12.pdf").read_bytes()
PNG = (Path(__file__).parents[1] / "fixtures" / "sample.png").read_bytes()


def _at(pdf: bytes, old: str, page: int = 0) -> tuple[float, float]:
    """Where `old` starts, as the browser would send it (PDF space, from the structure)."""
    for span in analyze(pdf).pages[page].spans:
        if old in span.text:
            return span.char_x[span.text.index(old)], span.y
    raise AssertionError(old)


def _text(pdf: bytes) -> str:
    """Text in reading order (inserted text sits at the end of the content stream)."""
    return " ".join(pymupdf.open("pdf", pdf)[0].get_text(sort=True).split())


def test_two_edits_on_one_line() -> None:
    date_x, y = _at(WORD, "01.12.2026")
    end_x, _ = _at(WORD, "28.02.2027")
    out, results = apply_ops(
        WORD,
        [
            ReplaceText(page=0, x=date_x, y=y, old="01.12.2026", text="02.12.2026"),
            ReplaceText(page=0, x=end_x, y=y, old="28.02.2027", text="31.03.2027"),
        ],
        {},
    )
    assert [r.ok for r in results] == [True, True], results
    assert "с 02.12.2026 по 31.03.2027" in _text(out)


def test_delete_text() -> None:
    x, y = _at(WORD, "Иванова ")
    out, results = apply_ops(WORD, [ReplaceText(page=0, x=x, y=y, old="Иванова ", text="")], {})
    assert results[0].ok, results
    assert "директора Ивана" in _text(out)


def test_add_text_and_image() -> None:
    ops: list[AnyOp] = [
        AddText(page=0, x=72, y=60, text="Согласовано", size=14, color="#1f4e9c", font="serif"),
        AddImage(page=0, rect=(400, 40, 480, 100), file_id="stamp"),
    ]
    out, results = apply_ops(WORD, ops, {"stamp": PNG})
    assert all(r.ok for r in results), results
    assert "Согласовано" in _text(out)
    assert analyze(out).pages[0].images


def test_delete_image() -> None:
    with_image, _ = apply_ops(
        WORD, [AddImage(page=0, rect=(400, 40, 480, 100), file_id="s")], {"s": PNG}
    )
    image = analyze(with_image).pages[0].images[0]
    out, results = apply_ops(with_image, [DeleteImage(page=0, xref=image.xref)], {})
    assert results[0].ok, results
    assert not analyze(out).pages[0].images


def test_failed_op_does_not_block_others() -> None:
    x, y = _at(WORD, "16.12.2026")
    out, results = apply_ops(
        WORD,
        [
            ReplaceText(page=0, x=x, y=y, old="99.99.9999", text="x"),
            ReplaceText(page=0, x=x, y=y, old="16.12.2026", text="17.12.2026"),
        ],
        {},
    )
    assert [(r.ok, r.error) for r in results] == [(False, "stale_target"), (True, None)]
    assert "17.12.2026" in _text(out)


def test_unsupported_chars() -> None:
    out, results = apply_ops(WORD, [AddText(page=0, x=72, y=60, text="Готово 🎉", size=12)], {})
    assert results[0].error == "unsupported_chars"
    assert out == WORD


def _ink(pdf: bytes) -> tuple[int, int, int, int]:
    """Bounding box of everything drawn, as the page is shown (rotation applied)."""
    from PIL import Image, ImageOps

    pix = pymupdf.open("pdf", pdf)[0].get_pixmap(dpi=72)
    gray = Image.frombytes("RGB", (pix.width, pix.height), pix.samples).convert("L")
    box = ImageOps.invert(gray).point(lambda v: 255 if v > 60 else 0).getbbox()
    assert box is not None
    return box


def _rotated_blank(rotation: int) -> bytes:
    doc = pymupdf.open()
    doc.new_page(width=595, height=842).set_rotation(rotation)
    return bytes(doc.tobytes())


def test_added_text_is_upright_on_a_rotated_page() -> None:
    for rotation in (90, 180, 270):
        out, results = apply_ops(
            _rotated_blank(rotation),
            [AddText(page=0, x=300, y=400, text="Long horizontal line", size=14)],
            {},
        )
        assert results[0].ok, results
        x0, y0, x1, y1 = _ink(out)
        assert x1 - x0 > 3 * (y1 - y0), (rotation, (x0, y0, x1, y1))


def test_added_image_is_upright_on_a_rotated_page() -> None:
    from PIL import Image

    wide = Image.new("RGB", (200, 40), (20, 20, 20))
    import io

    buffer = io.BytesIO()
    wide.save(buffer, "PNG")
    # A wide box on screen is a tall box in the page's own (unrotated) space.
    pdf = _rotated_blank(90)
    out, results = apply_ops(
        pdf, [AddImage(page=0, rect=(300, 300, 340, 500), file_id="w")], {"w": buffer.getvalue()}
    )
    assert results[0].ok, results
    x0, y0, x1, y1 = _ink(out)
    assert (x1 - x0) > 3 * (y1 - y0), (x0, y0, x1, y1)


def test_patch_takes_the_background_of_a_rotated_page() -> None:
    from craftik.pdf.editor import Patch

    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.draw_rect(page.rect, color=None, fill=(0.6, 0.9, 0.6))  # green paper
    page.set_rotation(90)
    out, results = apply_ops(
        bytes(doc.tobytes()), [Patch(page=0, rect=(100, 100, 300, 140), text="")], {}
    )
    assert results[0].ok, results
    shown = pymupdf.open("pdf", out)[0]
    pix = shown.get_pixmap(dpi=72)
    from PIL import Image

    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    colours = img.getcolors(maxcolors=4096) or []
    assert all(c[1] != (255, 255, 255) for c in colours if c[0] > 50), "patch is not white"


def test_each_added_text_keeps_its_own_font() -> None:
    out, results = apply_ops(
        WORD,
        [
            AddText(page=0, x=72, y=60, text="Serif", font="serif", bold=True),
            AddText(page=0, x=72, y=40, text="Mono", font="mono"),
        ],
        {},
    )
    assert all(r.ok for r in results)
    fonts = {
        s["text"]: s["font"]
        for b in pymupdf.open("pdf", out)[0].get_text("dict")["blocks"]
        for line in b.get("lines", [])
        for s in line["spans"]
        if s["text"] in ("Serif", "Mono")
    }
    assert "Serif-Bold" in fonts["Serif"] and "Mono" in fonts["Mono"], fonts


def test_long_mid_line_edit_reflows_without_too_long_warning() -> None:
    """A much longer mid-line replacement rewrites the span tail; no nag banner."""
    x, y = _at(WORD, "16.12.2026")
    out, results = apply_ops(
        WORD,
        [
            ReplaceText(
                page=0,
                x=x,
                y=y,
                old="16.12.2026",
                text="шестнадцатое декабря две тысячи двадцать шестого года",
            )
        ],
        {},
    )
    assert results[0].ok, results
    assert results[0].warning is None
    assert "шестнадцатое декабря" in _text(out)


def test_non_finite_coordinates_rejected() -> None:
    import pytest
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        AddText(page=0, x=float("nan"), y=1, text="x")
