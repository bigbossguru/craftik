# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Document structure for the editor: text spans, images and signatures, all in PDF user
space (origin bottom-left, page rotation not applied). The browser maps these coordinates to
the screen with PDF.js, which applies the rotation; the server maps them back to PyMuPDF."""

import pymupdf
from pydantic import BaseModel

from craftik.pdf._open import open_pdf
from craftik.pdf.structure import page_spans

Point = tuple[float, float]
Box = tuple[float, float, float, float]


class TextSpan(BaseModel):
    text: str
    x: float
    """Origin of the first character (left end of the baseline)."""
    y: float
    """Baseline."""
    size: float
    font: str
    bold: bool
    italic: bool
    color: str
    editable: bool
    reason: str | None
    char_x: list[float]
    """Left edge of every character, then the right edge of the last one."""
    bbox: Box
    """x0, y0 (bottom), x1, y1 (top)."""


class ImageBox(BaseModel):
    rect: Box
    xref: int
    """PDF object of the image: identifies it for deletion (a scan behind a logo has another)."""


class PageStructure(BaseModel):
    width: float
    """Visible area (CropBox), as PDF.js shows the page."""
    height: float
    box: Box
    """Visible area in PDF space: x0, y0, x1, y1."""
    rotation: int
    spans: list[TextSpan]
    images: list[ImageBox]


class DocumentStructure(BaseModel):
    pages: list[PageStructure]
    signed: bool
    """The document carries a digital signature: any edit invalidates it."""


def to_pdf(page: pymupdf.Page, point: Point) -> Point:
    p = pymupdf.Point(point) * ~page.transformation_matrix
    return (p.x, p.y)


def to_mupdf(page: pymupdf.Page, point: Point) -> Point:
    p = pymupdf.Point(point) * page.transformation_matrix
    return (p.x, p.y)


def rect_to_pdf(page: pymupdf.Page, rect: Box) -> Box:
    (ax, ay), (bx, by) = to_pdf(page, rect[:2]), to_pdf(page, rect[2:])
    return (_r(min(ax, bx)), _r(min(ay, by)), _r(max(ax, bx)), _r(max(ay, by)))


def rect_to_mupdf(page: pymupdf.Page, rect: Box) -> pymupdf.Rect:
    (ax, ay), (bx, by) = to_mupdf(page, rect[:2]), to_mupdf(page, rect[2:])
    return pymupdf.Rect(min(ax, bx), min(ay, by), max(ax, bx), max(ay, by))


def _r(value: float) -> float:
    return round(value, 2)


def _signed(doc: pymupdf.Document) -> bool:
    if doc.get_sigflags() > 0:
        return True
    for number in range(doc.page_count):
        for widget in doc[number].widgets() or []:
            if widget.field_type == pymupdf.PDF_WIDGET_TYPE_SIGNATURE:
                return True
    return False


def analyze_page(page: pymupdf.Page) -> PageStructure:
    spans: list[TextSpan] = []
    for span in page_spans(page):
        baseline = span.origin[1]
        edges = [left for left, _ in span.char_x] + [span.char_x[-1][1]]
        x, y = to_pdf(page, span.origin)
        spans.append(
            TextSpan(
                text=span.text,
                x=_r(x),
                y=_r(y),
                size=_r(span.size),
                font=span.font,
                bold=span.bold,
                italic=span.italic,
                color=span.color,
                editable=span.editable,
                reason=span.reason,
                char_x=[_r(to_pdf(page, (edge, baseline))[0]) for edge in edges],
                bbox=rect_to_pdf(page, span.bbox),
            )
        )
    images = [
        ImageBox(rect=rect_to_pdf(page, tuple(info["bbox"])), xref=info["xref"])
        for info in page.get_image_info(xrefs=True)
        if info["xref"]
    ]
    return PageStructure(
        width=_r(page.cropbox.width),
        height=_r(page.cropbox.height),
        box=tuple(_r(v) for v in page.cropbox),  # PyMuPDF reports it in PDF space already
        rotation=page.rotation,
        spans=spans,
        images=images,
    )


def analyze(pdf: bytes) -> DocumentStructure:
    doc = open_pdf(pdf)
    return DocumentStructure(
        pages=[analyze_page(doc[number]) for number in range(doc.page_count)],
        signed=_signed(doc),
    )
