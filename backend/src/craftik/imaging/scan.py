# mypy: disallow-untyped-calls=False
# (OpenCV is only partly typed.)
"""Photos of documents: find the sheet, straighten it, make the text readable.
Classic image processing only (no AI); the resolution is never increased."""

import io
from typing import Literal

import cv2
import numpy as np
import pillow_heif
from PIL import Image, ImageOps

pillow_heif.register_heif_opener()

Corners = list[tuple[float, float]]
"""Sheet corners as fractions of the photo: top-left, top-right, bottom-right, bottom-left."""
Mode = Literal["color", "gray", "bw", "original"]

DETECT_SIZE = 900
"""Long side of the copy the sheet is searched on."""
MIN_SHEET_SHARE = 0.15
"""A sheet must cover at least this share of the photo."""
PAPER_RATIOS = (1.4142, 1.2941)
"""A4 and US Letter, height / width."""
SNAP = 0.15
"""Measured proportions this close to a paper size are snapped to it: one photo at an angle
cannot tell the true proportions without knowing the camera."""


MAX_PIXELS = 50_000_000
"""Larger pictures are refused before decoding: a few kilobytes can unpack to gigabytes."""
MAX_SIDE = 3508
"""Long side photos are reduced to: A4 at 300 DPI, the most a page can use."""


class UnreadableImage(OSError):
    """Not a picture the decoder can read, or too large to unpack."""


def load_image(data: bytes, max_side: int = MAX_SIDE) -> np.ndarray:
    """JPEG, PNG, WebP or HEIC as a BGR array, turned as the camera's EXIF says,
    with the long side reduced to max_side (decoding JPEG at that size straight away)."""
    try:
        with Image.open(io.BytesIO(data)) as picture:
            if picture.width * picture.height > MAX_PIXELS:
                raise UnreadableImage("too many pixels")
            picture.draft("RGB", (max_side, max_side))
            upright = ImageOps.exif_transpose(picture).convert("RGB")
            upright.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            rgb = np.asarray(upright)
    except Image.DecompressionBombError as error:
        raise UnreadableImage("too many pixels") from error
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)


def _order(points: np.ndarray) -> np.ndarray:
    """Top-left, top-right, bottom-right, bottom-left."""
    s = points.sum(axis=1)
    d = np.diff(points, axis=1).ravel()
    return np.array(
        [points[np.argmin(s)], points[np.argmin(d)], points[np.argmax(s)], points[np.argmax(d)]],
        dtype=np.float32,
    )


def _whole_frame(quad: np.ndarray, w: int, h: int) -> bool:
    """A "sheet" that is the whole photo means no sheet was found."""
    frame = np.array([[0, 0], [w, 0], [w, h], [0, h]], dtype=np.float32)
    return bool(np.all(np.abs(_order(quad) - frame) < 0.01 * max(w, h)))


def detect_corners(image: np.ndarray) -> Corners | None:
    h, w = image.shape[:2]
    scale = DETECT_SIZE / max(h, w)
    small = cv2.resize(image, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
    gray = cv2.GaussianBlur(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY), (5, 5), 0)
    sh, sw = gray.shape
    candidates = []
    # Edges find a sheet on any background; a brightness threshold helps on busy desks.
    edges = cv2.dilate(cv2.Canny(gray, 40, 120), np.ones((3, 3), np.uint8))
    _, bright = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    for mask in (edges, bright):
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:5]:
            hull = cv2.convexHull(contour)
            approx = cv2.approxPolyDP(hull, 0.02 * cv2.arcLength(hull, True), True)
            area = cv2.contourArea(approx)
            quad = approx.reshape(-1, 2).astype(np.float32)
            if len(quad) != 4 or area < MIN_SHEET_SHARE * sh * sw or _whole_frame(quad, sw, sh):
                continue
            candidates.append((area, quad))
    if not candidates:
        return None
    best = _order(max(candidates, key=lambda c: c[0])[1])
    return [(float(x) / sw, float(y) / sh) for x, y in best]


def _paper_ratio(measured: float) -> float:
    sizes = [v for ratio in PAPER_RATIOS for v in (ratio, 1 / ratio)]
    closest = min(sizes, key=lambda v: abs(measured - v) / v)
    return closest if abs(measured - closest) / closest <= SNAP else measured


def warp(image: np.ndarray, corners: Corners) -> np.ndarray:
    """The sheet cut out and made rectangular."""
    h, w = image.shape[:2]
    # Corners dragged past each other are put back in order (no mirror image); corners that
    # no longer make a four-sided sheet mean "no sheet": the whole photo.
    raw = np.array([(x * w, y * h) for x, y in corners], dtype=np.float32)
    hull = cv2.convexHull(raw).reshape(-1, 2)
    if len(hull) < 4 or cv2.contourArea(hull) < 0.01 * w * h:
        return image
    pts = _order(hull)
    tl, tr, br, bl = pts
    width = (np.linalg.norm(tr - tl) + np.linalg.norm(br - bl)) / 2
    height = (np.linalg.norm(bl - tl) + np.linalg.norm(br - tr)) / 2
    height = width * _paper_ratio(height / width)
    out_w, out_h = round(width), round(height)
    target = np.array([[0, 0], [out_w, 0], [out_w, out_h], [0, out_h]], dtype=np.float32)
    matrix = cv2.getPerspectiveTransform(pts, target)
    return cv2.warpPerspective(image, matrix, (out_w, out_h), flags=cv2.INTER_CUBIC)


def _flatten_light(image: np.ndarray) -> np.ndarray:
    """Divide by the estimated paper background: shadows and yellowing go, paper turns white."""
    h, w = image.shape[:2]
    k = max(15, min(h, w) // 25) | 1
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k))
    background = cv2.morphologyEx(image, cv2.MORPH_CLOSE, kernel)  # text (dark) is closed over
    background = cv2.GaussianBlur(background, (0, 0), k / 2)
    # In place and in uint8 where possible: a page is ~9 MP, every float copy costs ~100 MB.
    ratio = image.astype(np.float32)
    ratio /= np.maximum(background, 1)
    del background
    # White point: most of a document is paper, so its brightest tenth becomes near white.
    white = float(np.percentile(ratio[::4, ::4], 90)) or 1.0
    ratio *= 250 / white
    np.clip(ratio, 0, 255, out=ratio)
    return ratio.astype(np.uint8)


def _sharpen(image: np.ndarray, amount: float) -> np.ndarray:
    blurred = cv2.GaussianBlur(image, (0, 0), 1.2)
    return cv2.addWeighted(image, 1 + amount, blurred, -amount, 0)


def _sauvola(gray: np.ndarray, strength: float) -> np.ndarray:
    """Adaptive black and white that copes with uneven light."""
    window = max(15, min(gray.shape) // 40) | 1
    g = gray.astype(np.float32)
    mean: np.ndarray = cv2.boxFilter(g, -1, (window, window))
    var: np.ndarray = cv2.sqrBoxFilter(g, -1, (window, window))  # mean of squares
    del g
    var -= mean * mean
    np.maximum(var, 0, out=var)
    std = np.sqrt(var, out=var)
    k = 0.15 + 0.2 * strength
    # threshold = mean * (1 + k * (std / 128 - 1)), computed in place
    std *= k / 128
    std += 1 - k
    std *= mean
    return np.where(gray > std, 255, 0).astype(np.uint8)


def enhance(image: np.ndarray, mode: Mode, strength: float) -> np.ndarray:
    """Readable document: white paper, dark text. strength 0..1 controls contrast and sharpness."""
    if mode == "original":
        return image
    denoised = cv2.medianBlur(image, 3)
    flat = _flatten_light(denoised)
    if mode == "bw":
        return _sauvola(cv2.cvtColor(flat, cv2.COLOR_BGR2GRAY), strength)
    lab = cv2.cvtColor(flat, cv2.COLOR_BGR2LAB)
    l_channel, a, b = cv2.split(lab)
    # Levels on lightness only (stamps and signatures keep their colour): the light is already
    # even, so a global stretch darkens text without the patchiness of local contrast.
    black = float(np.percentile(l_channel, 0.5)) * strength
    levels = np.clip((l_channel.astype(np.float32) - black) * 255 / max(255 - black, 1), 0, 255)
    color = cv2.cvtColor(cv2.merge((levels.astype(np.uint8), a, b)), cv2.COLOR_LAB2BGR)
    sharp = _sharpen(color, 0.3 + 0.9 * strength)
    if mode == "gray":
        return cv2.cvtColor(sharp, cv2.COLOR_BGR2GRAY)
    return sharp
