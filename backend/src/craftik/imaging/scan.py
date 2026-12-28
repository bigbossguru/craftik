# mypy: disallow-untyped-calls=False
# (OpenCV is only partly typed.)
"""Photos of documents: find the sheet, straighten it, make the text readable.
Classic image processing only (no AI); the resolution is never increased."""

from typing import Literal

import cv2
import numpy as np

from craftik.imaging.pictures import UnreadableImage as UnreadableImage  # re-exported
from craftik.imaging.pictures import open_picture

Corners = list[tuple[float, float]]
"""Sheet corners as fractions of the photo: top-left, top-right, bottom-right, bottom-left."""
Mode = Literal["color", "gray", "bw", "original"]
DocumentType = Literal["document", "id_card", "passport"]
"""A sheet of paper, an ID card (one side per photo) or an open passport (one spread per photo)."""

DETECT_SIZE = 900
"""Long side of the copy the sheet is searched on."""
MIN_SHARE: dict[DocumentType, float] = {"document": 0.15, "id_card": 0.04, "passport": 0.15}
"""The document must cover at least this share of the photo; a card on a desk is small."""
CARD_SIZES_MM: dict[DocumentType, tuple[float, float]] = {
    "id_card": (85.6, 53.98),
    "passport": (176.0, 125.0),
}
"""Width and height lying flat: an ISO/IEC 7810 ID-1 card, an open ID-3 passport."""
RATIOS: dict[DocumentType, tuple[float, ...]] = {
    "document": (1.4142, 1.2941),  # A4 and US Letter
    "id_card": (85.6 / 53.98,),
    "passport": (176 / 125,),
}
"""Known proportions, long side / short side."""
SNAP = 0.15
"""Measured proportions this close to a paper size are snapped to it: one photo at an angle
cannot tell the true proportions without knowing the camera."""
MAX_SKEW = 0.3
"""A card or passport seen at an angle differs from its true proportions by less than this."""
SIDE_GAP = 12
"""How far from a side, in pixels of the search copy, the colours are compared."""
MIN_CONTRAST = 10
"""Colour difference (Lab) between a document and the desk. Paper on both sides gives 2 to 5."""
OTHER_PAGE = 0.7
"""Lightness behind one side, from the desk (0) to the page itself (1), that means more paper."""
MIN_QUALITY = 0.2
"""Shapes less like the document than this are chance outlines: keeping the photo is safer."""
SPARE = 1.5
"""Pixels of the search copy left around a card: a sliver of the desk is better than lost print."""

MAX_SIDE = 3508
"""Long side photos are reduced to: A4 at 300 DPI, the most a page can use."""


def load_image(data: bytes, max_side: int = MAX_SIDE) -> np.ndarray:
    """A photo as a BGR array, upright and with the long side reduced to max_side."""
    rgb = np.asarray(open_picture(data, max_side).convert("RGB"))
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)


def _order(points: np.ndarray) -> np.ndarray:
    """Top-left, top-right, bottom-right, bottom-left."""
    s = points.sum(axis=1)
    d = np.diff(points, axis=1).ravel()
    return np.array(
        [points[np.argmin(s)], points[np.argmin(d)], points[np.argmax(s)], points[np.argmax(d)]],
        dtype=np.float32,
    )


def _proportions(ordered: np.ndarray) -> float:
    """Height / width of a sheet from its corners, before perspective is undone."""
    tl, tr, br, bl = ordered
    width = np.linalg.norm(tr - tl) + np.linalg.norm(br - bl)
    height = np.linalg.norm(bl - tl) + np.linalg.norm(br - tr)
    return float(height / max(width, 1e-6))


def _part_of_card(quad: np.ndarray, share: float) -> bool:
    """A small shape that is not card-like: the portrait on a card that fills the photo."""
    if share >= MIN_SHARE["document"]:
        return False
    measured = _proportions(_order(quad))
    true = _true_ratio(measured, "id_card")
    return abs(measured - true) / true > SNAP


def _whole_frame(quad: np.ndarray, w: int, h: int) -> bool:
    """A "sheet" that is the whole photo means no sheet was found."""
    frame = np.array([[0, 0], [w, 0], [w, h], [0, h]], dtype=np.float32)
    return bool(np.all(np.abs(_order(quad) - frame) < 0.01 * max(w, h)))


def _along_the_frame(quad: np.ndarray, w: int, h: int) -> bool:
    """A side that runs along the edge of the photo: a strip of the desk, not a card."""
    near = 0.01 * max(w, h)
    x, y = quad[:, 0], quad[:, 1]
    return any(int(np.sum(d < near)) >= 2 for d in (x, y, w - x, h - y))


def _stands_out(quad: np.ndarray, smooth_lab: np.ndarray, document_type: DocumentType) -> bool:
    """The desk begins behind every side. A table or a picture inside the document has the
    same paper on both sides of its frame; one page of a passport has the other page behind
    the fold: as light as itself, unlike the desk behind the other sides."""
    h, w = smooth_lab.shape[:2]
    corners = _order(quad)
    along = np.linspace(0.1, 0.9, 60)[:, None]
    behind, within = [], []
    for a, b in zip(corners, np.roll(corners, -1, axis=0), strict=True):
        dx, dy = (b - a) / max(float(np.linalg.norm(b - a)), 1e-6)
        points = a + along * (b - a)
        outward = np.array([dy, -dx]) * SIDE_GAP  # the corners go clockwise
        colours = []
        # Outside, inside, and farther outside: past the shadow in the fold of a passport.
        for side in (points + outward, points - outward, points + 3 * outward):
            x = np.clip(side[:, 0], 0, w - 1).astype(int)
            y = np.clip(side[:, 1], 0, h - 1).astype(int)
            colours.append(smooth_lab[y, x].astype(np.float32))
        if np.median(np.linalg.norm(colours[0] - colours[1], axis=1)) < MIN_CONTRAST:
            return False
        behind.append(max(float(np.median(colours[k][:, 0])) for k in (0, 2)))
        within.append(float(np.median(colours[1][:, 0])))
    if document_type != "passport":
        return True
    desk, page = float(np.median(behind)), float(np.median(within))
    return page - desk < MIN_CONTRAST or max(behind) - desk < OTHER_PAGE * (page - desk)


def _card_masks(
    smooth: np.ndarray, smooth_lab: np.ndarray, document_type: DocumentType
) -> list[np.ndarray]:
    """Where a card may be on a patterned desk: the grain is smoothed away, and colour tells
    the card from the desk where brightness does not."""
    edges = cv2.Canny(cv2.cvtColor(smooth, cv2.COLOR_BGR2GRAY), 40, 120)
    masks = [cv2.dilate(edges, np.ones((3, 3), np.uint8))]
    light, *colours = cv2.split(smooth_lab)
    splits = [cv2.threshold(c, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1] for c in colours]
    # One brightness threshold is not enough: print on the pages pulls it away from the desk.
    splits += [np.where(light > level, 255, 0).astype(np.uint8) for level in range(60, 240, 12)]
    for split in splits:
        for mask in (split, cv2.bitwise_not(split)):
            masks.append(cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((9, 9), np.uint8)))
            if document_type == "passport":  # the shadow in the fold parts the two pages
                joined = cv2.morphologyEx(masks[-1], cv2.MORPH_CLOSE, np.ones((25, 25), np.uint8))
                masks.append(joined)
    return masks


def _likeness(quad: np.ndarray, document_type: DocumentType) -> float:
    """1 for the exact proportions of the document, 0 for a shape that cannot be one.
    Paper comes in any size, so every sheet is as good as another."""
    if document_type == "document":
        return 1.0
    measured = _proportions(_order(quad))
    true = _true_ratio(measured, document_type)
    return max(0.0, 1 - abs(measured - true) / true / MAX_SKEW)


def _around(quad: np.ndarray, hull: np.ndarray) -> np.ndarray:
    """The quad with its sides along the straight edges of the shape. Its own corners sit on
    the rounded corners of the card, so its sides run inside and would cut the print off."""
    corners = _order(quad)
    outline = hull.reshape(-1, 2).astype(np.float32)
    steps = np.linspace(0, 1, 50, endpoint=False)[:, None]
    ends = np.roll(outline, -1, axis=0)
    dense = np.concatenate([a + steps * (b - a) for a, b in zip(outline, ends, strict=True)])
    lines = []  # normal and offset of each side
    for a, b in zip(corners, np.roll(corners, -1, axis=0), strict=True):
        length = max(float(np.linalg.norm(b - a)), 1e-6)
        dx, dy = (b - a) / length
        outward = np.array([dy, -dx])  # the corners go clockwise
        along, off = (dense - a) @ np.array([dx, dy]) / length, (dense - a) @ outward
        straight = dense[(along > 0.15) & (along < 0.85) & (np.abs(off) < 0.06 * length)]
        if len(straight) < 2:
            return corners
        vx, vy, x, y = cv2.fitLine(straight.astype(np.float32), cv2.DIST_HUBER, 0, 0.01, 0.01)[:, 0]
        normal = np.array([vy, -vx])
        if normal @ outward < 0:
            normal = -normal
        bulge = float(np.max((straight - (x, y)) @ normal))
        lines.append((normal, float(normal @ (x, y)) + min(bulge, 0.01 * length) + SPARE))
    fitted = []
    for (n1, d1), (n2, d2) in zip([lines[-1], *lines[:-1]], lines, strict=True):
        if abs(n1[0] * n2[1] - n1[1] * n2[0]) < 0.5:  # not a corner
            return corners
        fitted.append(np.linalg.solve(np.array([n1, n2]), np.array([d1, d2])))
    return np.array(fitted, dtype=np.float32)


def detect_corners(image: np.ndarray, document_type: DocumentType = "document") -> Corners | None:
    h, w = image.shape[:2]
    scale = DETECT_SIZE / max(h, w)
    small = cv2.resize(image, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
    gray = cv2.GaussianBlur(cv2.cvtColor(small, cv2.COLOR_BGR2GRAY), (5, 5), 0)
    sh, sw = gray.shape
    min_area = MIN_SHARE[document_type] * sh * sw
    candidates = []
    # Edges find a sheet on any background; a brightness threshold helps on busy desks.
    edges = cv2.dilate(cv2.Canny(gray, 40, 120), np.ones((3, 3), np.uint8))
    _, bright = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    masks = [edges, bright]
    if document_type != "document":
        smooth = cv2.medianBlur(small, 11)
        smooth_lab = cv2.cvtColor(smooth, cv2.COLOR_BGR2LAB)
        masks += _card_masks(smooth, smooth_lab, document_type)
    for mask in masks:
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:5]:
            hull = cv2.convexHull(contour)
            approx = cv2.approxPolyDP(hull, 0.02 * cv2.arcLength(hull, True), True)
            area = cv2.contourArea(approx)
            quad = approx.reshape(-1, 2).astype(np.float32)
            if len(quad) != 4 or area < min_area or _whole_frame(quad, sw, sh):
                continue
            if document_type != "document" and (
                _along_the_frame(quad, sw, sh) or not _stands_out(quad, smooth_lab, document_type)
            ):
                continue
            if document_type == "id_card" and _part_of_card(quad, area / (sh * sw)):
                continue
            quality = _likeness(quad, document_type)
            if document_type != "document":  # a piece of the desk caught along leaves gaps
                quality *= min(1.0, cv2.contourArea(contour) / area) ** 4
            if quality >= MIN_QUALITY:
                candidates.append((area * quality, quad, hull))
    if not candidates:
        return None
    _, quad, hull = max(candidates, key=lambda c: c[0])
    best = _order(quad) if document_type == "document" else _around(quad, hull)
    return [(min(max(float(x) / sw, 0), 1), min(max(float(y) / sh, 0), 1)) for x, y in best]


def _true_ratio(measured: float, document_type: DocumentType) -> float:
    if document_type != "document":  # the size is known, however steep the angle
        (ratio,) = RATIOS[document_type]
        return ratio if measured >= 1 else 1 / ratio
    sizes = [v for ratio in RATIOS[document_type] for v in (ratio, 1 / ratio)]
    closest = min(sizes, key=lambda v: abs(measured - v) / v)
    return closest if abs(measured - closest) / closest <= SNAP else measured


def warp(
    image: np.ndarray, corners: Corners, document_type: DocumentType = "document"
) -> np.ndarray:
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
    height = width * _true_ratio(_proportions(pts), document_type)
    out_w, out_h = round(width), round(height)
    target = np.array([[0, 0], [out_w, 0], [out_w, out_h], [0, out_h]], dtype=np.float32)
    matrix = cv2.getPerspectiveTransform(pts, target)
    return cv2.warpPerspective(image, matrix, (out_w, out_h), flags=cv2.INTER_CUBIC)


def lay_flat(image: np.ndarray) -> np.ndarray:
    """A card or passport shot upright, turned to lie on its long side as on the A4 sheet."""
    h, w = image.shape[:2]
    return cv2.rotate(image, cv2.ROTATE_90_COUNTERCLOCKWISE) if h > w else image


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


def _enhance_card(image: np.ndarray, mode: Mode, strength: float) -> np.ndarray:
    """Clearer print on coloured plastic or patterned paper: the background is part of the
    document, so it is not whitened, and the portrait keeps its tones."""
    denoised = cv2.bilateralFilter(image, 5, 20, 5)
    l_channel, a, b = cv2.split(cv2.cvtColor(denoised, cv2.COLOR_BGR2LAB))
    # Local contrast at half weight: enough for faded print, no blotches on the face.
    local = cv2.createCLAHE(clipLimit=1 + 1.5 * strength, tileGridSize=(8, 8)).apply(l_channel)
    light = cv2.addWeighted(l_channel, 0.5, local, 0.5, 0).astype(np.float32)
    # Levels are stretched only part of the way to full black and white.
    dark, bright = (float(v) for v in np.percentile(light, (1, 99)))
    low = dark * 0.7 * strength
    high = bright + (255 - bright) * (1 - 0.7 * strength)
    light = np.clip((light - low) * 255 / max(high - low, 1), 0, 255)
    color = cv2.cvtColor(cv2.merge((light.astype(np.uint8), a, b)), cv2.COLOR_LAB2BGR)
    sharp = _sharpen(color, 0.4 + 1.2 * strength)
    if mode == "color":
        return sharp
    gray = cv2.cvtColor(sharp, cv2.COLOR_BGR2GRAY)
    return _sauvola(gray, strength) if mode == "bw" else gray


def enhance(
    image: np.ndarray, mode: Mode, strength: float, document_type: DocumentType = "document"
) -> np.ndarray:
    """Readable document: white paper, dark text. strength 0..1 controls contrast and sharpness."""
    if mode == "original":
        return image
    if document_type != "document":
        return _enhance_card(image, mode, strength)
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
