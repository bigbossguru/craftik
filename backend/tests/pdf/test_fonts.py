# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Fallback font choice: match the embedded family, not the unreliable serif flag."""

from craftik.pdf.fonts import fallback_families
from craftik.pdf.structure import Span


def _span(font: str, *, serif: bool = False, mono: bool = False, bold: bool = False) -> Span:
    return Span(
        id="0-0-0",
        text="x",
        bbox=(0, 0, 10, 10),
        origin=(0, 0),
        font=font,
        size=12,
        color="#000000",
        bold=bold,
        italic=False,
        serif=serif,
        mono=mono,
        char_x=[(0, 10)],
        char_origin=[(0, 0)],
        editable=True,
    )


def test_dejavu_sans_falls_back_to_dejavu_even_if_marked_serif() -> None:
    # PyMuPDF often sets the serif flag on DejaVuSans; the name must win.
    assert fallback_families(_span("DejaVuSans", serif=True)) == ("DejaVuSans",)
    assert fallback_families(_span("ABCDEF+DejaVuSans", serif=True)) == ("DejaVuSans",)


def test_named_sans_beats_serif_flag() -> None:
    assert fallback_families(_span("SomeCustomSans", serif=True)) == ("LiberationSans",)


def test_arial_and_times_unchanged() -> None:
    assert fallback_families(_span("ArialMT"))[0] == "LiberationSans"
    assert fallback_families(_span("TimesNewRomanPSMT"))[0] == "LiberationSerif"
