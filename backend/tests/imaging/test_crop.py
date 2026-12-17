import io
import zipfile
from pathlib import Path

import pytest
from PIL import Image

from craftik.imaging.crop import ResultTooLarge, centered_box, crop_picture, write_zip
from craftik.imaging.pictures import open_picture


def test_centered_box_keeps_the_ratio() -> None:
    assert centered_box(4000, 3000, 16 / 9) == pytest.approx((0, 0.125, 1, 0.875))
    assert centered_box(3000, 4000, 1) == pytest.approx((0, 0.125, 1, 0.875))


def test_box_is_on_the_picture_as_seen_after_exif_rotation() -> None:
    stored = Image.new("RGB", (400, 200), "blue")
    stored.paste("red", (0, 0, 200, 200))  # left half red: on top once turned upright
    exif = Image.Exif()
    exif[0x0112] = 6  # shown turned 90° clockwise
    data = io.BytesIO()
    stored.save(data, "JPEG", exif=exif)
    top = crop_picture(open_picture(data.getvalue()), (0, 0, 1, 0.5), size=None)
    assert top.size == (200, 200)
    r, _, b = top.getpixel((100, 100))  # type: ignore[misc]
    assert r > 200 and b < 60


def test_exact_size_without_a_box_crops_the_centre_and_resizes() -> None:
    out = crop_picture(Image.new("RGB", (4000, 3000)), None, size=(1080, 1080))
    assert out.size == (1080, 1080)


def test_zip_keeps_every_file_and_the_chosen_format(tmp_path: Path) -> None:
    pictures = [Image.new("RGB", (40, 30), c) for c in ("red", "green", "blue")]
    target = tmp_path / "out.zip"
    write_zip(
        [
            ("a.jpg", "image/jpeg", pictures[0]),
            ("a.jpg", "image/jpeg", pictures[1]),
            ("scan.heic", "image/heic", pictures[2]),
        ],
        "same",
        target,
    )
    with zipfile.ZipFile(target) as archive:
        assert archive.namelist() == ["a_cropped.jpg", "a_cropped (2).jpg", "scan_cropped.jpg"]
    write_zip([("a.jpg", "image/jpeg", pictures[0])], "png", target)
    with zipfile.ZipFile(target) as archive:
        assert archive.namelist() == ["a_cropped.png"]
        assert Image.open(archive.open("a_cropped.png")).format == "PNG"


def test_box_with_no_area_still_gives_a_picture() -> None:
    assert crop_picture(Image.new("RGB", (20, 20)), (1, 1, 1, 1)).size == (1, 1)


def test_zip_stops_once_it_grows_past_the_limit(tmp_path: Path) -> None:
    noise = Image.effect_noise((300, 300), 80).convert("RGB")
    with pytest.raises(ResultTooLarge):
        write_zip(
            [("a.png", "image/png", noise)] * 5, "png", tmp_path / "out.zip", max_bytes=100_000
        )
