# mypy: disallow-untyped-calls=False
# (OpenCV is only partly typed.)
import io

import cv2
import numpy as np
import pillow_heif
import pytest
from PIL import Image

from craftik.imaging.scan import UnreadableImage, detect_corners, enhance, load_image, warp

from .conftest import Photo, page_image


def test_detects_sheet_corners(photo: Photo) -> None:
    found = detect_corners(photo.image)
    assert found is not None
    for (fx, fy), (tx, ty) in zip(found, photo.corners, strict=True):
        assert abs(fx - tx) < 0.02 and abs(fy - ty) < 0.02, (found, photo.corners)


def test_no_sheet_returns_none() -> None:
    assert detect_corners(np.full((900, 1200, 3), 120, np.uint8)) is None


def test_warp_gives_a4_proportions(photo: Photo) -> None:
    flat = warp(photo.image, photo.corners)
    h, w = flat.shape[:2]
    assert abs(h / w - 1.294) < 0.01  # Letter-sized source page (612 x 792 pt), snapped


def test_enhance_whitens_paper_keeps_ink(photo: Photo) -> None:
    flat = enhance(warp(photo.image, photo.corners), "color", 0.6)
    gray = cv2.cvtColor(flat, cv2.COLOR_BGR2GRAY)
    paper = gray[gray > 128]
    assert np.median(paper) > 235
    corners = [gray[:60, :60], gray[:60, -60:], gray[-60:, :60], gray[-60:, -60:]]
    assert (
        max(float(np.median(c)) for c in corners) - min(float(np.median(c)) for c in corners) < 12
    )
    assert np.percentile(gray, 1) < 100  # text stays dark


def test_bw_is_two_tone(photo: Photo) -> None:
    flat = enhance(warp(photo.image, photo.corners), "bw", 0.6)
    assert set(np.unique(flat)) <= {0, 255}


def test_heic_and_exif_rotation() -> None:
    pillow_heif.register_heif_opener()
    rgb = cv2.cvtColor(page_image(50), cv2.COLOR_BGR2RGB)
    heic = io.BytesIO()
    Image.fromarray(rgb).save(heic, "HEIF")
    assert load_image(heic.getvalue()).shape[:2] == rgb.shape[:2]

    turned = io.BytesIO()
    exif = Image.Exif()
    exif[0x0112] = 6  # Orientation: rotate 90° clockwise when shown
    Image.fromarray(rgb).save(turned, "JPEG", exif=exif)
    h, w = rgb.shape[:2]
    assert load_image(turned.getvalue()).shape[:2] == (w, h)


def test_load_image_shrinks_large_photos_and_refuses_bombs() -> None:
    big = io.BytesIO()
    Image.new("RGB", (5000, 3000), "white").save(big, "JPEG")
    assert max(load_image(big.getvalue(), max_side=3508).shape[:2]) == 3508

    # A few kilobytes that would unpack to 56 megapixels.
    bomb = io.BytesIO()
    Image.new("L", (8000, 7000)).save(bomb, "PNG")
    with pytest.raises(UnreadableImage):
        load_image(bomb.getvalue())


def test_warp_survives_crossed_and_collapsed_corners(photo: Photo) -> None:
    ordered = warp(photo.image, photo.corners)
    tl, tr, br, bl = photo.corners
    crossed = warp(photo.image, [tr, tl, br, bl])  # top corners dragged past each other
    assert crossed.shape == ordered.shape
    assert np.array_equal(crossed, ordered)  # not a mirror image
    collapsed = warp(photo.image, [tl, tl, br, bl])  # no area left: the whole photo is used
    assert collapsed.shape == photo.image.shape
