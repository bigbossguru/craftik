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
