# mypy: disallow-untyped-calls=False
# (OpenCV is only partly typed.)
import io

import cv2
import numpy as np
import pillow_heif
import pytest
from PIL import Image

from craftik.imaging.scan import (
    DocumentType,
    UnreadableImage,
    detect_corners,
    enhance,
    load_image,
    warp,
)

from .conftest import Photo, make_card_photo, make_spread, page_image, wooden_desk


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


def test_small_card_is_found_only_as_a_card() -> None:
    card = make_card_photo()
    assert detect_corners(card.image) is None  # too small for a sheet of paper
    found = detect_corners(card.image, "id_card")
    assert found is not None
    for (fx, fy), (tx, ty) in zip(found, card.corners, strict=True):
        assert abs(fx - tx) < 0.02 and abs(fy - ty) < 0.02, (found, card.corners)


def test_card_on_a_wooden_desk_is_not_cut_out_with_the_wood() -> None:
    card = make_card_photo(desk=wooden_desk(1600, 1200))
    found = detect_corners(card.image, "id_card")
    assert found is not None
    for (fx, fy), (tx, ty) in zip(found, card.corners, strict=True):
        assert abs(fx - tx) < 0.02 and abs(fy - ty) < 0.02, (found, card.corners)


def test_both_pages_of_a_passport_are_kept_across_a_dark_fold() -> None:
    spread = make_spread().astype(np.float32)
    spread[:, :700] *= 1.12  # a laminated page is lighter than the paper one
    spread[:, 680:720] *= 0.55  # the shadow in the fold
    photo = wooden_desk(2000, 1500)
    photo[250:1250, 300:1700] = np.clip(spread, 0, 255)
    found = detect_corners(photo.astype(np.uint8), "passport")
    assert found is not None
    true = [(0.15, 1 / 6), (0.85, 1 / 6), (0.85, 5 / 6), (0.15, 5 / 6)]
    assert np.abs(np.array(found) - true).max() < 0.02, found


def test_one_page_is_not_taken_for_the_whole_passport() -> None:
    spread = make_spread()
    spread[:, 680:720] = spread[:, 680:720] * 0.55  # the shadow in the fold
    spread[620:, :260] = 35  # a dark portrait in the very corner hides the outline
    photo = wooden_desk(2000, 1500)
    photo[250:1250, 300:1700] = spread
    found = detect_corners(photo.astype(np.uint8), "passport")
    # One page on its side has the proportions of the spread; the whole photo is the safe answer.
    assert found is None or found[1][0] - found[0][0] > 0.65, found


@pytest.mark.parametrize("wood", [False, True])
def test_no_edge_of_a_card_with_round_corners_is_cut_off(wood: bool) -> None:
    card = make_card_photo(desk=wooden_desk(1600, 1200) if wood else None)
    found = detect_corners(card.image, "id_card")
    assert found is not None
    size = np.array([1600, 1200])
    outline = (np.array(found) * size).astype(np.float32)
    for corner in np.array(card.corners) * size:
        inside = cv2.pointPolygonTest(outline, (float(corner[0]), float(corner[1])), True)
        assert -0.5 < inside < 12, (inside, found)  # nothing lost, and hardly any desk


def test_table_inside_a_passport_is_not_taken_for_the_passport() -> None:
    spread = make_spread()
    assert detect_corners(spread, "passport") is None  # it fills the photo: keep all of it

    photo = wooden_desk(2000, 1500)
    photo[250:1250, 300:1700] = spread
    found = detect_corners(photo.astype(np.uint8), "passport")
    assert found is not None
    true = [(0.15, 1 / 6), (0.85, 1 / 6), (0.85, 5 / 6), (0.15, 5 / 6)]
    assert np.abs(np.array(found) - true).max() < 0.02, found


@pytest.mark.parametrize(("kind", "ratio"), [("id_card", 85.6 / 53.98), ("passport", 176 / 125)])
def test_warp_gives_true_document_proportions(kind: DocumentType, ratio: float) -> None:
    card = make_card_photo()
    flat = warp(card.image, card.corners, kind)
    assert abs(flat.shape[1] / flat.shape[0] - ratio) < 0.01


def test_portrait_on_a_cropped_card_is_not_taken_for_the_card() -> None:
    card = np.full((1080, 1712, 3), (205, 175, 140), np.uint8)
    cv2.rectangle(card, (120, 300), (480, 775), (60, 70, 90), -1)  # 9 % of the picture
    assert detect_corners(card, "id_card") is None


def test_card_shot_at_a_steep_angle_keeps_its_true_proportions() -> None:
    image = np.full((1000, 1000, 3), 200, np.uint8)
    squeezed = [(0.2, 0.3), (0.8, 0.3), (0.8, 0.8), (0.2, 0.8)]  # 1.2 instead of 1.586
    flat = warp(image, squeezed, "id_card")
    assert abs(flat.shape[1] / flat.shape[0] - 85.6 / 53.98) < 0.01


@pytest.mark.parametrize("kind", ["id_card", "passport"])
def test_enhance_sharpens_a_card_and_keeps_its_colour(kind: DocumentType) -> None:
    card = make_card_photo()
    flat = warp(card.image, card.corners, kind)
    better = enhance(flat, "color", 0.6, kind)
    # The blue background is not bleached to white, as paper would be.
    before, after = (np.median(i.reshape(-1, 3), axis=0) for i in (flat, better))
    assert after[0] - after[2] > 0.7 * (before[0] - before[2])
    # Text stands out more than on the photo.
    contrast = [float(np.ptp(np.percentile(i, (2, 98)))) for i in (flat, better)]
    assert contrast[1] > contrast[0]
