# mypy: disallow-untyped-calls=False
# (PyMuPDF and OpenCV are only partly typed.)
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
import pymupdf
import pytest

CORPUS = Path(__file__).parents[1] / "corpus" / "synthetic"


@dataclass
class Photo:
    image: np.ndarray
    """BGR photo of a document lying on a dark desk, shot at an angle."""
    corners: list[tuple[float, float]]
    """True sheet corners as fractions: top-left, top-right, bottom-right, bottom-left."""


def page_image(dpi: int = 100) -> np.ndarray:
    page = pymupdf.open(CORPUS / "word-00-contract-times-new-roman-12.pdf")[0]
    pix = page.get_pixmap(dpi=dpi)
    rgb = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)


def make_photo(width: int = 1600, height: int = 1200) -> Photo:
    sheet = page_image()
    h, w = sheet.shape[:2]
    # Yellowed paper with a shadow from the top-left corner.
    shade = np.linspace(0.62, 1.0, w)[None, :] * np.linspace(0.75, 1.0, h)[:, None]
    tinted = sheet.astype(np.float32) * shade[:, :, None] * np.array([0.82, 0.93, 1.0])
    corners_px = np.array([[430, 90], [1180, 150], [1240, 1120], [360, 1080]], dtype=np.float32)
    matrix = cv2.getPerspectiveTransform(
        np.array([[0, 0], [w, 0], [w, h], [0, h]], dtype=np.float32), corners_px
    )
    desk = np.full((height, width, 3), (52, 44, 38), np.float32)
    warped = cv2.warpPerspective(tinted, matrix, (width, height))
    mask = cv2.warpPerspective(np.ones((h, w), np.float32), matrix, (width, height))[:, :, None]
    photo = desk * (1 - mask) + warped * mask
    noise = np.random.default_rng(7).normal(0, 4, photo.shape)
    image = np.clip(photo + noise, 0, 255).astype(np.uint8)
    corners = [(float(x) / width, float(y) / height) for x, y in corners_px]
    return Photo(image=image, corners=corners)


@pytest.fixture
def photo() -> Photo:
    return make_photo()


def wooden_desk(width: int, height: int) -> np.ndarray:
    """Light wood: brownish, with dark grain along the boards and uneven light."""
    rng = np.random.default_rng(3)
    grain = cv2.GaussianBlur(rng.normal(0, 1, (height, width)), (0, 0), sigmaX=60, sigmaY=2)
    bands = cv2.GaussianBlur(rng.normal(0, 1, (height, width)), (0, 0), sigmaX=300, sigmaY=25)
    light = 150 + 22 * grain / grain.std() + 14 * bands / bands.std()
    desk: np.ndarray = light[:, :, None] * np.array([0.82, 0.93, 1.0])
    return desk


def make_spread(width: int = 1400, height: int = 1000) -> np.ndarray:
    """An open passport seen from above: two beige pages, a ruled table on the left one."""
    spread = np.full((height, width, 3), (188, 204, 216), np.uint8)
    cv2.line(spread, (width // 2, 0), (width // 2, height), (150, 165, 178), 4)
    for x in range(70, 631, 140):
        cv2.line(spread, (x, 150), (x, 930), (50, 50, 50), 3)
    for y in (150, 280, 930):
        cv2.line(spread, (70, y), (630, y), (50, 50, 50), 3)
    for row in range(8):
        cv2.putText(spread, f"SPECIMEN {row}", (780, 200 + 90 * row), 0, 1.4, (60, 50, 50), 3)
    return spread


def make_card_photo(width: int = 1600, height: int = 1200, desk: np.ndarray | None = None) -> Photo:
    """A blue ID card (rounded corners, small print) that takes about 8 % of the photo."""
    w, h = 856, 540
    card = np.full((h, w, 3), (205, 175, 140), np.uint8)
    cv2.rectangle(card, (50, 130), (270, 420), (120, 140, 170), -1)
    for row in range(6):
        cv2.putText(card, f"SPECIMEN {row} 0123456", (310, 160 + 55 * row), 0, 1.1, (60, 45, 40), 2)
    shape = np.zeros((h, w), np.float32)
    r = 32
    cv2.rectangle(shape, (r, 0), (w - r, h), 1, -1)
    cv2.rectangle(shape, (0, r), (w, h - r), 1, -1)
    for center in ((r, r), (w - r, r), (r, h - r), (w - r, h - r)):
        cv2.circle(shape, center, r, 1, -1)
    corners_px = np.array([[560, 420], [1055, 435], [1050, 750], [550, 735]], dtype=np.float32)
    matrix = cv2.getPerspectiveTransform(
        np.array([[0, 0], [w, 0], [w, h], [0, h]], dtype=np.float32), corners_px
    )
    mask = cv2.warpPerspective(shape, matrix, (width, height))[:, :, None]
    warped = cv2.warpPerspective(card, matrix, (width, height)).astype(np.float32)
    if desk is None:
        desk = np.full((height, width, 3), (52, 44, 38), np.float32)
    photo = desk * (1 - mask) + warped * mask
    photo += np.random.default_rng(7).normal(0, 3, photo.shape)
    corners = [(float(x) / width, float(y) / height) for x, y in corners_px]
    return Photo(image=np.clip(photo, 0, 255).astype(np.uint8), corners=corners)
