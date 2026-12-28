# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Rewrite every editable text span with one open font family so the document looks uniform."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

import pymupdf

from craftik.pdf.fonts import _base_name, _open_font
from craftik.pdf.glyphs import Unsupported, remove_glyphs
from craftik.pdf.structure import page_spans
from craftik.settings import load_settings

MAX_COMPRESSION = 0.05


@dataclass(frozen=True)
class NormalizeResult:
    ok: bool
    rewritten: int = 0
    error: str | None = None


@dataclass(frozen=True)
class _SpanJob:
    page_no: int
    text: str
    origins: list[tuple[float, float]]
    origin: tuple[float, float]
    size: float
    color: str
    bold: bool
    italic: bool
    width: float


def _style(bold: bool, italic: bool) -> str:
    if bold and italic:
        return "BoldItalic"
    return "Bold" if bold else "Italic" if italic else "Regular"


def _alias(name: str) -> str:
    return "c" + re.sub(r"[^A-Za-z0-9]", "", name)[:24]


def _rgb(color: str) -> tuple[float, float, float]:
    return (int(color[1:3], 16) / 255, int(color[3:5], 16) / 255, int(color[5:7], 16) / 255)


def span_uses_family(font_name: str, family: str) -> bool:
    """True if the span is already drawn with this open family (subset prefix allowed)."""
    base = re.sub(r"[^a-z0-9]", "", _base_name(font_name).lower())
    target = re.sub(r"[^a-z0-9]", "", family.lower())
    return target in base


def family_buffer(family: str, bold: bool, italic: bool, fonts_dir: Path) -> tuple[str, bytes]:
    style = _style(bold, italic)
    path = fonts_dir / f"{family}-{style}.ttf"
    if not path.exists():
        path = fonts_dir / f"{family}-Regular.ttf"
    _, data = _open_font(path)
    return f"{family}-{style}", data


def _remove_text(page: pymupdf.Page, rect: pymupdf.Rect) -> None:
    page.add_redact_annot(rect)
    page.apply_redactions(
        images=pymupdf.PDF_REDACT_IMAGE_NONE,
        graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
        text=pymupdf.PDF_REDACT_TEXT_REMOVE,
    )


def _rewrite_one(
    pdf: bytes,
    job: _SpanJob,
    family: str,
    fonts_dir: Path,
) -> bytes:
    doc = pymupdf.open("pdf", pdf)
    page = doc[job.page_no]
    try:
        removed = remove_glyphs(pdf, job.page_no, job.origins, tuple(page.transformation_matrix))
        doc = pymupdf.open("pdf", removed)
        page = doc[job.page_no]
    except Unsupported:
        # Whole-span redaction: may shift neighbours slightly; better than mixed fonts.
        x0 = min(o[0] for o in job.origins)
        x1 = x0 + job.width
        ys = [o[1] for o in job.origins]
        top, bottom = min(ys) - job.size, max(ys) + job.size * 0.3
        _remove_text(page, pymupdf.Rect(x0, top, x1, bottom))

    name, data = family_buffer(family, job.bold, job.italic, fonts_dir)
    alias = _alias(name)
    page.insert_font(fontname=alias, fontbuffer=data)
    font = pymupdf.Font(fontbuffer=data)
    width = font.text_length(job.text, fontsize=job.size)
    origin = pymupdf.Point(job.origin[0], job.origin[1])
    morph = None
    if job.width > 0 and width > job.width:
        needed = 1 - job.width / width
        if needed <= MAX_COMPRESSION:
            morph = (origin, pymupdf.Matrix(1 - needed, 1))
    page.insert_text(
        origin,
        job.text,
        fontname=alias,
        fontsize=job.size,
        color=_rgb(job.color),
        morph=morph,
    )
    return bytes(doc.tobytes(deflate=True))


def normalize_document_fonts(
    pdf: bytes,
    family: str,
    fonts_dir: Path | None = None,
) -> tuple[bytes, NormalizeResult]:
    """Replace every editable span that is not already `family` with that open font."""
    fonts_dir = fonts_dir or load_settings().fonts_dir
    if not (fonts_dir / f"{family}-Regular.ttf").exists():
        return pdf, NormalizeResult(ok=False, error="font_not_found")

    doc = pymupdf.open("pdf", pdf)
    jobs: list[_SpanJob] = []
    for page_no in range(doc.page_count):
        for span in page_spans(doc[page_no]):
            if not span.editable or not span.text.strip():
                continue
            if span_uses_family(span.font, family):
                continue
            if span.char_x:
                width = span.char_x[-1][1] - span.char_x[0][0]
            else:
                width = span.bbox[2] - span.bbox[0]
            jobs.append(
                _SpanJob(
                    page_no=page_no,
                    text=span.text,
                    origins=list(span.char_origin),
                    origin=span.origin,
                    size=span.size,
                    color=span.color,
                    bold=span.bold,
                    italic=span.italic,
                    width=width,
                )
            )

    rewritten = 0
    for job in jobs:
        try:
            pdf = _rewrite_one(pdf, job, family, fonts_dir)
            rewritten += 1
        except Exception:
            # Skip spans we cannot rewrite; partial normalize is still better than mixed glyphs.
            continue
    return pdf, NormalizeResult(ok=True, rewritten=rewritten)
