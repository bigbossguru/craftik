# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Text spans of a PDF page with the font information needed to edit them in place."""

from typing import Any

import pymupdf
from pydantic import BaseModel

Rect = tuple[float, float, float, float]

# PyMuPDF span flags
_ITALIC = 2
_SERIF = 4
_MONO = 8
_BOLD = 16


class Span(BaseModel):
    id: str
    text: str
    bbox: Rect
    origin: tuple[float, float]
    font: str
    size: float
    color: str
    bold: bool
    italic: bool
    serif: bool
    mono: bool
    char_x: list[tuple[float, float]]
    """Left and right edge of every character, for editing part of a span."""
    char_origin: list[tuple[float, float]]
    """Baseline origin of every character: identifies its glyph in the content stream."""
    editable: bool
    reason: str | None = None


def _looks_like_mojibake(text: str) -> bool:
    """cp1251 bytes read as Latin-1 (old 1C / Delphi exports without ToUnicode): most letters
    fall in U+00C0..U+00FF, which real text in any language never does."""
    letters = [c for c in text if c.isalpha()]
    accented = [c for c in letters if "\u00c0" <= c <= "\u00ff"]
    return len(accented) >= 3 and len(accented) * 2 >= len(letters)


def _reason(text: str, line: dict[str, Any], span: dict[str, Any]) -> str | None:
    """Why a span cannot be edited as text, or None if it can."""
    if "\ufffd" in text or any(ord(c) < 0x20 and c not in "\t\n" for c in text):
        return "no_unicode"  # the font has no reliable map from glyphs to characters
    if _looks_like_mojibake(text):
        return "no_unicode"
    if tuple(round(v, 3) for v in line["dir"]) != (1.0, 0.0):
        return "rotated"
    if span.get("alpha", 255) == 0:
        return "invisible"
    return None


def page_spans(page: pymupdf.Page) -> list[Span]:
    spans: list[Span] = []
    data = page.get_text("rawdict", flags=pymupdf.TEXTFLAGS_RAWDICT)
    for b, block in enumerate(data["blocks"]):
        if block["type"] != 0:
            continue
        for ln, line in enumerate(block["lines"]):
            for s, span in enumerate(line["spans"]):
                chars = span["chars"]
                text = "".join(c["c"] for c in chars)
                if not text.strip():
                    continue
                flags = span["flags"]
                reason = _reason(text, line, span)
                spans.append(
                    Span(
                        id=f"{b}-{ln}-{s}",
                        text=text,
                        bbox=tuple(span["bbox"]),
                        origin=tuple(span["origin"]),
                        font=span["font"],
                        size=span["size"],
                        color=f"#{span['color']:06x}",
                        bold=bool(flags & _BOLD),
                        italic=bool(flags & _ITALIC),
                        serif=bool(flags & _SERIF),
                        mono=bool(flags & _MONO),
                        char_x=[(c["bbox"][0], c["bbox"][2]) for c in chars],
                        char_origin=[tuple(c["origin"]) for c in chars],
                        editable=reason is None,
                        reason=reason,
                    )
                )
    return spans
