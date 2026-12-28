# mypy: disallow-untyped-calls=False
# (PyMuPDF and OpenCV are only partly typed.)
"""A4 pages from images: one per page, or cards and passports two to a page in real size."""

import io
from collections.abc import Iterable
from typing import Literal

import cv2
import numpy as np
import pymupdf
from PIL import Image
from pydantic import BaseModel

from craftik.imaging.scan import CARD_SIZES_MM, DocumentType

A4 = (595.0, 842.0)
MARGINS = {"none": 0.0, "narrow": 18.0, "normal": 36.0}
MM = 72 / 25.4
CARDS_PER_PAGE = 2
CARD_GAP = 15 * MM


class A4Settings(BaseModel):
    orientation: Literal["auto", "portrait", "landscape"] = "auto"
    fit: Literal["fit", "fill"] = "fit"
    """fit: whole image inside the margins; fill: the area is covered, overflow cut off."""
    margins: Literal["none", "narrow", "normal"] = "narrow"
    dpi: Literal[150, 300] = 300
    size: Literal["normal", "small"] = "normal"


def _page_size(image: np.ndarray, orientation: str) -> tuple[float, float]:
    h, w = image.shape[:2]
    landscape = orientation == "landscape" or (orientation == "auto" and w > h)
    return (A4[1], A4[0]) if landscape else A4


def _crop_to(image: np.ndarray, ratio: float) -> np.ndarray:
    """Centre crop to width / height = ratio (for "fill")."""
    h, w = image.shape[:2]
    if w / h > ratio:
        new_w = round(h * ratio)
        x = (w - new_w) // 2
        return image[:, x : x + new_w]
    new_h = round(w / ratio)
    y = (h - new_h) // 2
    return image[y : y + new_h]


def _encode(image: np.ndarray, size: str) -> bytes:
    """Black-and-white pages as 1-bit PNG, the rest as JPEG."""
    two_tone = image.ndim == 2 and set(np.unique(image).tolist()) <= {0, 255}
    if image.ndim == 3:
        picture = Image.fromarray(cv2.cvtColor(image, cv2.COLOR_BGR2RGB))
    else:
        picture = Image.fromarray(image)
    out = io.BytesIO()
    if two_tone:
        picture.convert("1").save(out, "PNG", optimize=True)
    else:
        picture.save(out, "JPEG", quality=85 if size == "normal" else 60, optimize=True)
    return out.getvalue()


def _fit_into(area: pymupdf.Rect, w: int, h: int) -> pymupdf.Rect:
    """The largest centred rectangle of proportions w : h inside the area."""
    scale = min(area.width / w, area.height / h)
    tw, th = w * scale, h * scale
    x0 = area.x0 + (area.width - tw) / 2
    y0 = area.y0 + (area.height - th) / 2
    return pymupdf.Rect(x0, y0, x0 + tw, y0 + th)


def _insert(
    page: pymupdf.Page, target: pymupdf.Rect, image: np.ndarray, settings: A4Settings
) -> None:
    # Never more pixels than the chosen resolution needs; never upscaled.
    h, w = image.shape[:2]
    max_w = round(target.width / 72 * settings.dpi)
    if w > max_w:
        two_tone = image.ndim == 2 and set(np.unique(image).tolist()) <= {0, 255}
        image = cv2.resize(image, (max_w, round(h * max_w / w)), interpolation=cv2.INTER_AREA)
        if two_tone:  # resizing blends edges into grey: keep the page black and white
            image = np.where(image > 127, 255, 0).astype(np.uint8)
    page.insert_image(target, stream=_encode(image, settings.size), keep_proportion=False)


def _card_slot(position: int, size_mm: tuple[float, float]) -> pymupdf.Rect:
    """Place of a card on a portrait page: one under the other, the pair in the centre."""
    w, h = size_mm[0] * MM, size_mm[1] * MM
    x0 = (A4[0] - w) / 2
    top = (A4[1] - CARDS_PER_PAGE * h - (CARDS_PER_PAGE - 1) * CARD_GAP) / 2
    y0 = top + position * (h + CARD_GAP)
    return pymupdf.Rect(x0, y0, x0 + w, y0 + h)


def build_pdf(
    images: Iterable[np.ndarray],
    settings: A4Settings,
    document_type: DocumentType = "document",
) -> bytes:
    """Cards and passports have a fixed layout: orientation, fit and margins do not apply."""
    doc = pymupdf.open()
    if document_type != "document":
        size = CARD_SIZES_MM[document_type]
        for number, image in enumerate(images):
            position = number % CARDS_PER_PAGE
            if position == 0:
                page = doc.new_page(width=A4[0], height=A4[1])
            h, w = image.shape[:2]
            _insert(page, _fit_into(_card_slot(position, size), w, h), image, settings)
        cards: bytes = doc.tobytes(garbage=3, deflate=True)
        return cards
    margin = MARGINS[settings.margins]
    for image in images:
        width, height = _page_size(image, settings.orientation)
        page = doc.new_page(width=width, height=height)
        area = pymupdf.Rect(margin, margin, width - margin, height - margin)
        if settings.fit == "fill":
            image = _crop_to(image, area.width / area.height)
            target = area
        else:
            h, w = image.shape[:2]
            target = _fit_into(area, w, h)
        _insert(page, target, image, settings)
    out: bytes = doc.tobytes(garbage=3, deflate=True)
    return out
