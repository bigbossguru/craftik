# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Editor operations, applied one by one: a failed operation is reported and skipped, the
others still apply. Coordinates are PDF user space (see analyze.py)."""

import io
import re
from collections import Counter
from collections.abc import Sequence
from typing import Annotated, Literal, cast

import pikepdf
import pymupdf
from pydantic import BaseModel, ConfigDict, Field

from craftik.pdf import PdfOperationError
from craftik.pdf._open import open_pdf
from craftik.pdf.analyze import Box, rect_to_mupdf, to_mupdf
from craftik.pdf.edit import EditResult, patch_area, replace_text
from craftik.pdf.fonts import can_draw, family_font
from craftik.pdf.structure import page_spans

Color = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]
Text = Annotated[str, Field(max_length=2000)]
TOLERANCE = 0.6


class OpModel(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)


class ReplaceText(OpModel):
    """Replace `old`, starting at the character whose origin is (x, y); empty text deletes it."""

    op: Literal["replace_text"] = "replace_text"
    page: int = Field(ge=0)
    x: float
    y: float
    old: Annotated[str, Field(min_length=1, max_length=2000)]
    text: Text


class AddText(OpModel):
    op: Literal["add_text"] = "add_text"
    page: int = Field(ge=0)
    x: float
    y: float
    """Baseline of the first line."""
    text: Annotated[str, Field(min_length=1, max_length=2000)]
    size: float = Field(default=12, gt=0, le=200)
    color: Color = "#000000"
    font: Literal["sans", "serif", "mono"] = "sans"
    bold: bool = False
    italic: bool = False


class AddImage(OpModel):
    op: Literal["add_image"] = "add_image"
    page: int = Field(ge=0)
    rect: Box
    file_id: str


class DeleteImage(OpModel):
    op: Literal["delete_image"] = "delete_image"
    page: int = Field(ge=0)
    xref: int = Field(gt=0)


class Patch(OpModel):
    op: Literal["patch"] = "patch"
    page: int = Field(ge=0)
    rect: Box
    text: Text
    size: float | None = Field(default=None, gt=0, le=200)


Op = Annotated[ReplaceText | AddText | AddImage | DeleteImage | Patch, Field(discriminator="op")]


class OpResult(BaseModel):
    ok: bool
    error: str | None = None
    warning: str | None = None
    """too_long: the new text did not fit its place even squeezed by 5 %."""
    font_substituted: bool = False


def _rgb(color: str) -> tuple[float, float, float]:
    return (int(color[1:3], 16) / 255, int(color[3:5], 16) / 255, int(color[5:7], 16) / 255)


def _page(doc: pymupdf.Document, number: int) -> pymupdf.Page:
    if number >= doc.page_count:
        raise PdfOperationError("bad_request")
    return doc[number]


def _op_result(result: EditResult) -> OpResult:
    return OpResult(
        ok=result.ok,
        error=result.error,
        warning=result.warning,
        font_substituted=result.font_substituted,
    )


def _replace(pdf: bytes, op: ReplaceText, *, x_shift: float = 0.0) -> tuple[bytes, OpResult, float]:
    """Apply one replace. `x_shift` compensates for earlier reflows on this baseline."""
    doc = open_pdf(pdf)
    page = _page(doc, op.page)
    ox, oy = to_mupdf(page, (op.x, op.y))
    ox += x_shift
    for span in page_spans(page):
        for i, (cx, cy) in enumerate(span.char_origin):
            if abs(cx - ox) > TOLERANCE or abs(cy - oy) > TOLERANCE:
                continue
            # After a prior reflow, unshifted X/Y can land on a different glyph. With
            # x_shift applied, still require the expected text at the hit.
            if span.text[i : i + len(op.old)] != op.old:
                continue
            out, result = replace_text(
                pdf, op.page, span.id, i, i + len(op.old), op.text, expected=op.old
            )
            return out, _op_result(result), result.tail_shift
    return pdf, OpResult(ok=False, error="stale_target"), 0.0


def _add_text(pdf: bytes, op: AddText) -> tuple[bytes, OpResult]:
    font = family_font(op.font, op.bold, op.italic)
    if not can_draw(font.buffer, op.text.replace("\n", "")):
        return pdf, OpResult(ok=False, error="unsupported_chars")
    doc = open_pdf(pdf)
    page = _page(doc, op.page)
    before = Counter(c for c in page.get_text() if not c.isspace())
    # One resource name per font: a shared name would make every added text use the first font.
    alias = "cadd" + re.sub(r"[^A-Za-z0-9]", "", font.name)
    page.insert_font(fontname=alias, fontbuffer=font.buffer)
    x, y = to_mupdf(page, (op.x, op.y))
    page.insert_text(
        (x, y),
        op.text,
        fontname=alias,
        fontsize=op.size,
        color=_rgb(op.color),
        lineheight=1.2,
        rotate=page.rotation,  # upright as the page is shown
    )
    out: bytes = doc.tobytes(deflate=True)
    after = Counter(c for c in pymupdf.open("pdf", out)[op.page].get_text() if not c.isspace())
    if after != before + Counter(c for c in op.text if not c.isspace()):
        return pdf, OpResult(ok=False, error="verification_failed")
    return out, OpResult(ok=True)


def _add_image(pdf: bytes, op: AddImage, images: dict[str, bytes]) -> tuple[bytes, OpResult]:
    if op.file_id not in images:
        return pdf, OpResult(ok=False, error="file_not_found")
    doc = open_pdf(pdf)
    page = _page(doc, op.page)
    page.insert_image(
        rect_to_mupdf(page, op.rect),
        stream=images[op.file_id],
        keep_proportion=False,  # the box already has the image's proportions on screen
        rotate=page.rotation,  # upright as the page is shown
    )
    out: bytes = doc.tobytes(deflate=True)
    return out, OpResult(ok=True)


def _delete_image(pdf: bytes, op: DeleteImage) -> tuple[bytes, OpResult]:
    """Drop the drawing of this image from the page (its `Do` operators). Replacing the image
    with an empty one would leave it in the document, still listed and selectable."""
    _page(open_pdf(pdf), op.page)
    with pikepdf.open(io.BytesIO(pdf)) as doc:
        page = doc.pages[op.page]
        resources = cast(pikepdf.Dictionary, page.obj.get("/Resources", pikepdf.Dictionary()))
        xobjects = cast(pikepdf.Dictionary, resources.get("/XObject", pikepdf.Dictionary()))
        names = {str(name) for name, obj in xobjects.items() if obj.objgen[0] == op.xref}
        ops = pikepdf.parse_content_stream(page)
        kept = [o for o in ops if not (str(o.operator) == "Do" and str(o.operands[0]) in names)]
        if not names or len(kept) == len(ops):
            return pdf, OpResult(ok=False, error="stale_target")
        page.obj.Contents = doc.make_stream(pikepdf.unparse_content_stream(kept))
        buffer = io.BytesIO()
        doc.save(buffer)
    return buffer.getvalue(), OpResult(ok=True)


def _patch(pdf: bytes, op: Patch) -> tuple[bytes, OpResult]:
    doc = open_pdf(pdf)
    page = _page(doc, op.page)
    area = rect_to_mupdf(page, op.rect)
    out, result = patch_area(pdf, op.page, (area.x0, area.y0, area.x1, area.y1), op.text, op.size)
    return out, OpResult(ok=result.ok, error=result.error, font_substituted=True)


AnyOp = ReplaceText | AddText | AddImage | DeleteImage | Patch


def apply_ops(
    pdf: bytes,
    ops: Sequence[AnyOp],
    images: dict[str, bytes],
) -> tuple[bytes, list[OpResult]]:
    results: list[OpResult] = []
    # After a mid-line reflow, glyphs to the right move. Later ops still carry the
    # pre-edit X from analyze — accumulate MuPDF-space shifts per baseline.
    shifts: list[tuple[int, float, float, float]] = []
    for op in ops:
        try:
            if isinstance(op, ReplaceText):
                doc = open_pdf(pdf)
                page = _page(doc, op.page)
                ox, oy = to_mupdf(page, (op.x, op.y))
                x_shift = sum(
                    dx
                    for page_no, baseline, edit_x, dx in shifts
                    if page_no == op.page and abs(baseline - oy) <= 2.0 and edit_x <= ox + TOLERANCE
                )
                pdf, result, tail_shift = _replace(pdf, op, x_shift=x_shift)
                if result.ok and tail_shift:
                    shifts.append((op.page, oy, ox, tail_shift))
            elif isinstance(op, AddText):
                pdf, result = _add_text(pdf, op)
            elif isinstance(op, AddImage):
                pdf, result = _add_image(pdf, op, images)
            elif isinstance(op, DeleteImage):
                pdf, result = _delete_image(pdf, op)
            else:
                pdf, result = _patch(pdf, op)
        except PdfOperationError as error:
            result = OpResult(ok=False, error=error.code)
        except Exception:  # malformed content: skip the operation, keep the rest
            result = OpResult(ok=False, error="verification_failed")
        results.append(result)
    return pdf, results
