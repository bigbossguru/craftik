# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Choose the font for new text: the document's own embedded font if it can draw every
character, otherwise an open font with the same metrics."""

import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

import pymupdf

from craftik.pdf.structure import Span
from craftik.settings import load_settings

# Font families by keywords in the original font name, best match first.
_FAMILIES: list[tuple[tuple[str, ...], tuple[str, ...]]] = [
    (("dejavusansmono",), ("DejaVuSansMono",)),
    (("dejavuserif",), ("DejaVuSerif",)),
    (("dejavu",), ("DejaVuSans",)),
    (("calibri",), ("Carlito", "LiberationSans")),
    (("cambria",), ("Caladea", "LiberationSerif")),
    (("times", "georgia", "garamond", "book"), ("LiberationSerif",)),
    (("courier", "consol", "mono"), ("LiberationMono",)),
    (("arial", "helvetica", "verdana", "tahoma", "segoe", "roboto"), ("LiberationSans",)),
]


@dataclass(frozen=True)
class ResolvedFont:
    name: str
    buffer: bytes
    substituted: bool

    @property
    def family(self) -> str:
        """'LiberationSerif-Bold' → 'LiberationSerif'; embedded aliases stay as-is."""
        for style in ("BoldItalic", "Bold", "Italic", "Regular"):
            suffix = f"-{style}"
            if self.name.endswith(suffix):
                return self.name[: -len(suffix)]
        return self.name


def _base_name(name: str) -> str:
    """'BCDGEE+TimesNewRomanPSMT' -> 'TimesNewRomanPSMT' (drop the subset prefix)."""
    return re.sub(r"^[A-Z]{6}\+", "", name)


def _style(span: Span) -> str:
    if span.bold and span.italic:
        return "BoldItalic"
    return "Bold" if span.bold else "Italic" if span.italic else "Regular"


def _draws(font: pymupdf.Font, text: str) -> bool:
    """Every character has a glyph with an outline (subsets keep empty glyph slots)."""
    for char in set(text):
        if not font.has_glyph(ord(char)):
            return False
        if not char.isspace():
            box = font.glyph_bbox(ord(char))
            if box.width <= 0 or box.height <= 0:
                return False
    return True


@lru_cache(maxsize=64)
def _open_font(path: Path) -> tuple[pymupdf.Font, bytes]:
    data = path.read_bytes()
    return pymupdf.Font(fontbuffer=data), data


def fallback_families(span: Span) -> tuple[str, ...]:
    """Pick open families that match the embedded font.

    Prefer the font *name* over PyMuPDF's serif/mono flags: DejaVuSans is often
    flagged as serif, which would wrongly pick Liberation Serif.
    """
    name = span.font.lower()
    for keywords, families in _FAMILIES:
        if any(k in name for k in keywords):
            return families
    if span.mono or "mono" in name:
        return ("LiberationMono",)
    # "Sans" in the name beats an incorrect serif flag.
    if "sans" in name or "gothic" in name or "grotesk" in name:
        return ("LiberationSans",)
    if "serif" in name or span.serif:
        return ("LiberationSerif",)
    return ("LiberationSans",)


def resolve_font(
    doc: pymupdf.Document,
    page: pymupdf.Page,
    span: Span,
    text: str,
    fonts_dir: Path | None = None,
) -> ResolvedFont:
    target = _base_name(span.font)
    for xref, _ext, _type, basefont, *_ in page.get_fonts():
        if _base_name(basefont) != target:
            continue
        buffer = doc.extract_font(xref)[3]
        if not buffer:
            continue
        font = pymupdf.Font(fontbuffer=buffer)
        if font.is_writable and _draws(font, text):
            return ResolvedFont(f"emb{xref}", buffer, substituted=False)

    fonts_dir = fonts_dir or load_settings().fonts_dir
    style = _style(span)
    candidates = [*fallback_families(span), "LiberationSans"]
    for family in candidates:
        path = fonts_dir / f"{family}-{style}.ttf"
        if not path.exists():
            path = fonts_dir / f"{family}-Regular.ttf"
        font, data = _open_font(path)
        if _draws(font, text):
            return ResolvedFont(f"{family}-{style}", data, substituted=True)
    font_path = fonts_dir / "LiberationSans-Regular.ttf"
    return ResolvedFont("LiberationSans-Regular", font_path.read_bytes(), substituted=True)


def can_draw(buffer: bytes, text: str) -> bool:
    return _draws(pymupdf.Font(fontbuffer=buffer), text)


FAMILIES = {"sans": "LiberationSans", "serif": "LiberationSerif", "mono": "LiberationMono"}


def family_font(
    family: str, bold: bool, italic: bool, fonts_dir: Path | None = None
) -> ResolvedFont:
    """An open font for text the user adds to a page."""
    fonts_dir = fonts_dir or load_settings().fonts_dir
    style = (
        "BoldItalic" if bold and italic else "Bold" if bold else "Italic" if italic else "Regular"
    )
    name = f"{FAMILIES[family]}-{style}"
    _, data = _open_font(fonts_dir / f"{name}.ttf")
    return ResolvedFont(name, data, substituted=False)
