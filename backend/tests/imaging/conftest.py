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
