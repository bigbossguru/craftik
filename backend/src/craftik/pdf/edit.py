# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Edit text inside a PDF. Every function takes PDF bytes and returns new bytes plus a
result; when an edit cannot be verified, the original bytes come back unchanged."""

import re
import statistics
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import pymupdf

from craftik.pdf.fonts import can_draw, resolve_font
from craftik.pdf.glyphs import Unsupported, remove_glyphs
from craftik.pdf.structure import Rect, page_spans
from craftik.settings import load_settings

MAX_SAMPLE_PIXELS = 200_000
"""Pixels read to find a patch's background and ink colours."""

MAX_COMPRESSION = 0.05
"""New text may be squeezed horizontally by at most 5 % to fit the old text's width."""


def _join_tail(prefix: str, tail: str, *, extra_space: bool) -> str:
    """Join the replacement with the rest of the span; keep a clear gap before digits/words.

    When the new word is wider than the old one (`extra_space`), insert an additional
    space so Cyrillic does not sit flush against the following token.
    """
    rest = tail.lstrip(" \t\u00a0")
    if not rest:
        return prefix
    gap = "  " if extra_space else " "
    base = prefix.rstrip(" \t\u00a0")
    return base + gap + rest


@dataclass(frozen=True)
class EditResult:
    ok: bool
    font_substituted: bool = False
    font_family: str | None = None
    """Open font family used when substituted, e.g. LiberationSerif."""
    compressed: float = 0.0
    warning: str | None = None
    error: str | None = None
    method: str | None = None
    """How the old text was removed: "content" (exact) or "redaction" (fallback)."""
    tail_shift: float = 0.0
    """MuPDF X delta applied to glyphs after the edit when the line was reflowed."""


def _chars(text: str) -> Counter[str]:
    return Counter(c for c in text if not c.isspace())


def _rgb(color: str) -> tuple[float, float, float]:
    return (int(color[1:3], 16) / 255, int(color[3:5], 16) / 255, int(color[5:7], 16) / 255)


def _alias(name: str) -> str:
    return "c" + re.sub(r"[^A-Za-z0-9]", "", name)[:24]


def _grow(rect: pymupdf.Rect, d: float) -> pymupdf.Rect:
    return pymupdf.Rect(rect.x0 - d, rect.y0 - d, rect.x1 + d, rect.y1 + d)


def _drawn_at(page: pymupdf.Page, text: str, origins: list[tuple[float, float]]) -> bool:
    """Is any of these characters still drawn at its old origin?"""
    wanted = [(c, x, y) for c, (x, y) in zip(text, origins, strict=True) if not c.isspace()]
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                for c in span["chars"]:
                    ox, oy = c["origin"]
                    for char, x, y in wanted:
                        if c["c"] == char and abs(ox - x) < 0.3 and abs(oy - y) < 0.3:
                            return True
    return False


def _still_at(page: pymupdf.Page, char: str, origin: tuple[float, float]) -> bool:
    """Is this character still drawn at the same origin (to 0.1 pt)?"""
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                for c in span["chars"]:
                    ox, oy = c["origin"]
                    if c["c"] == char and abs(ox - origin[0]) < 0.1 and abs(oy - origin[1]) < 0.1:
                        return True
    return False


def _remove_text(page: pymupdf.Page, rect: pymupdf.Rect) -> None:
    """Remove only the characters under rect: lines, fills and images stay."""
    page.add_redact_annot(rect)
    page.apply_redactions(
        images=pymupdf.PDF_REDACT_IMAGE_NONE,
        graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
        text=pymupdf.PDF_REDACT_TEXT_REMOVE,
    )


def replace_text(
    pdf: bytes,
    page_no: int,
    span_id: str,
    start: int,
    end: int,
    new_text: str,
    fonts_dir: Path | None = None,
    expected: str | None = None,
) -> tuple[bytes, EditResult]:
    """Replace characters [start, end) of a span with new_text in the same font, size,
    colour and baseline. `expected` is the old text the caller saw: span ids change after
    an edit, so a mismatch means the target is stale and nothing is changed."""
    doc = pymupdf.open("pdf", pdf)
    page = doc[page_no]
    span = next((s for s in page_spans(page) if s.id == span_id), None)
    if span is None:
        return pdf, EditResult(ok=False, error="span_not_found")
    if not span.editable:
        return pdf, EditResult(ok=False, error="not_editable")
    if not (0 <= start < end <= len(span.text)):
        return pdf, EditResult(ok=False, error="bad_range")

    old = span.text[start:end]
    if expected is not None and old != expected:
        return pdf, EditResult(ok=False, error="stale_target")
    before = page.get_text()
    x0 = span.char_x[start][0]
    top, bottom = span.bbox[1], span.bbox[3]

    # If the new word is only slightly wider, claim following spaces and squeeze ≤5 %.
    # If it still does not fit (typical Latin→Cyrillic), reflow the rest of the span at
    # natural width — never squash the edited word into the old Latin slot.
    expand_end = end
    insert = new_text
    reflow_tail = False
    room = span.char_x[end - 1][1] - x0
    if not span.text[end:].strip():
        room = max(room, span.bbox[2] - x0)
    face: pymupdf.Font | None = None
    resolved = None
    if new_text:
        resolved = resolve_font(doc, page, span, new_text, fonts_dir)
        if not can_draw(resolved.buffer, new_text):
            return pdf, EditResult(ok=False, error="unsupported_chars")
        face = pymupdf.Font(fontbuffer=resolved.buffer)
        width = face.text_length(new_text, fontsize=span.size)
        while width > room and expand_end < len(span.text) and span.text[expand_end].isspace():
            room = span.char_x[expand_end][1] - x0
            expand_end += 1
        if expand_end > end and not new_text[-1:].isspace():
            insert = new_text + " "
            width = face.text_length(insert, fontsize=span.size)
        if (
            width > room
            and room > 0
            and (1 - room / width) > MAX_COMPRESSION
            and span.text[end:].strip()
        ):
            # Rewrite from the edit through the end of the span so glyphs stay full-width.
            # Extra space when the new word is wider — keeps a visible gap before "1031".
            # Only when this span still has a non-space tail; a following differently styled
            # run is a separate span and cannot be moved here — that case gets too_long.
            expand_end = len(span.text)
            insert = _join_tail(new_text, span.text[end:], extra_space=True)
            width = face.text_length(insert, fontsize=span.size)
            room = max(room, span.bbox[2] - x0)
            reflow_tail = True

    x1 = span.char_x[expand_end - 1][1]
    removed = span.text[start:expand_end]
    old_width = x1 - x0
    try:
        # Exact removal in the content stream: the rest of the line keeps its place.
        pdf_removed = remove_glyphs(
            pdf,
            page_no,
            span.char_origin[start:expand_end],
            tuple(page.transformation_matrix),
        )
        doc = pymupdf.open("pdf", pdf_removed)
        page = doc[page_no]
        method = "content"
    except Unsupported:
        # MuPDF redaction: handles any page, but may shift text after the range.
        inset = (bottom - top) * 0.25
        _remove_text(page, pymupdf.Rect(x0 + 0.3, top + inset, x1 - 0.3, bottom - inset))
        method = "redaction"
    if _drawn_at(page, old, span.char_origin[start:end]):
        # Another copy of the text sits on the same spot (fill + stroke, fake bold).
        return pdf, EditResult(ok=False, error="duplicate_text", method=method)

    compressed, warning, substituted = 0.0, None, False
    font_family: str | None = None
    tail_shift = 0.0
    if insert and resolved is not None and face is not None:
        substituted = resolved.substituted
        font_family = resolved.family if substituted else None
        alias = _alias(resolved.name)
        page.insert_font(fontname=alias, fontbuffer=resolved.buffer)
        width = face.text_length(insert, fontsize=span.size)
        origin = pymupdf.Point(x0, span.origin[1])
        morph = None
        if width > room > 0:
            needed = 1 - room / width
            if needed <= MAX_COMPRESSION:
                compressed = needed
                morph = (origin, pymupdf.Matrix(1 - needed, 1))
            elif not reflow_tail:
                # Still overlapping the next glyphs (no tail to rewrite) — tell the UI.
                warning = "too_long"
            # After a line reflow the insert is intentionally full-width: no nag warning.
        if reflow_tail:
            drawn_width = width * (1 - compressed) if compressed else width
            tail_shift = drawn_width - old_width
        page.insert_text(
            origin,
            insert,
            fontname=alias,
            fontsize=span.size,
            color=_rgb(span.color),
            morph=morph,
        )

    out: bytes = doc.tobytes(deflate=True)
    result_page = pymupdf.open("pdf", out)[page_no]
    if _chars(result_page.get_text()) != _chars(before) - _chars(removed) + _chars(insert):
        return pdf, EditResult(ok=False, error="verification_failed")
    if not reflow_tail:
        following = next(
            (i for i in range(expand_end, len(span.text)) if not span.text[i].isspace()), None
        )
        if following is not None and not _still_at(
            result_page, span.text[following], span.char_origin[following]
        ):
            return pdf, EditResult(ok=False, error="text_shifted")
    return out, EditResult(
        ok=True,
        font_substituted=substituted,
        font_family=font_family,
        compressed=compressed,
        warning=warning,
        method=method,
        tail_shift=tail_shift,
    )


def _patch_colors(
    page: pymupdf.Page, rect: pymupdf.Rect
) -> tuple[tuple[float, float, float], tuple[float, float, float]]:
    """Background from the ring around rect, ink from the darkest pixels inside it."""
    ring = 3
    # Pixels are sampled on the page as shown (rotation applied), at a resolution that keeps
    # the sample small however large the area is.
    shown = _grow(rect, 2) * page.rotation_matrix
    dpi = max(
        10, min(150, int(72 * (MAX_SAMPLE_PIXELS / max(shown.width * shown.height, 1)) ** 0.5))
    )
    pix = page.get_pixmap(dpi=dpi, clip=shown, colorspace=pymupdf.csRGB)
    w, h, n, data = pix.width, pix.height, pix.n, pix.samples
    border: list[tuple[int, int, int]] = []
    inside: list[tuple[int, int, int]] = []
    for y in range(h):
        for x in range(w):
            i = (y * w + x) * n
            px = (data[i], data[i + 1], data[i + 2])
            (border if x < ring or y < ring or x >= w - ring or y >= h - ring else inside).append(
                px
            )
    bg = tuple(statistics.median(p[c] for p in border) / 255 for c in range(3))
    dark = [p for p in inside if sum(p) < 3 * 110]
    ink = (
        tuple(statistics.median(p[c] for p in dark) / 255 for c in range(3)) if dark else (0, 0, 0)
    )
    return bg, ink  # type: ignore[return-value]


def patch_area(
    pdf: bytes,
    page_no: int,
    rect: Rect,
    new_text: str,
    size: float | None = None,
    fonts_dir: Path | None = None,
) -> tuple[bytes, EditResult]:
    """For scans: cover the area with its own background colour and write new text on top."""
    doc = pymupdf.open("pdf", pdf)
    page = doc[page_no]
    area = pymupdf.Rect(rect) & page.mediabox  # never larger than the page
    if area.is_empty:
        return pdf, EditResult(ok=False, error="bad_request")
    bg, ink = _patch_colors(page, area)
    _remove_text(page, area)  # text under the patch (invisible OCR layer, broken fonts) goes too
    page.draw_rect(area, color=None, fill=bg, overlay=True)

    fonts_dir = fonts_dir or load_settings().fonts_dir
    font_file = fonts_dir / "LiberationSans-Regular.ttf"
    # Text is laid out on the page as shown, then mapped back to the page's own space.
    shown = area * page.rotation_matrix
    size = size or shown.height * 0.75
    width = pymupdf.Font(fontfile=str(font_file)).text_length(new_text, fontsize=size)
    if width > shown.width:
        size *= shown.width / width
    page.insert_font(fontname="cpatch", fontfile=str(font_file))
    baseline = shown.y1 - (shown.height - size) / 2 - size * 0.2
    origin = pymupdf.Point(shown.x0 + 0.5, baseline) * page.derotation_matrix
    page.insert_text(
        origin, new_text, fontname="cpatch", fontsize=size, color=ink, rotate=page.rotation
    )

    out: bytes = doc.tobytes(deflate=True)
    found = pymupdf.open("pdf", out)[page_no].get_text(clip=_grow(area, 1))
    if new_text not in " ".join(found.split()):
        return pdf, EditResult(ok=False, error="verification_failed")
    return out, EditResult(ok=True, font_substituted=True, font_family="LiberationSans")
