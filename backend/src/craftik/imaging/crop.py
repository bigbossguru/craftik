"""Batch crop: the same cut on many pictures, packed into one ZIP."""

import io
import os
import zipfile
from collections.abc import Iterable
from pathlib import PurePath
from typing import Literal

from PIL import Image

Box = tuple[float, float, float, float]
"""x0, y0, x1, y1 as fractions of the upright picture."""
Format = Literal["same", "jpeg", "png", "webp"]

# What a picture is saved as: PIL format and extension. HEIC and GIF have no "same" that a
# browser shows everywhere (and a GIF frame is a still), so they become JPEG and PNG.
_SAME = {
    "image/jpeg": ("JPEG", "jpg"),
    "image/png": ("PNG", "png"),
    "image/webp": ("WEBP", "webp"),
    "image/heic": ("JPEG", "jpg"),
    "image/gif": ("PNG", "png"),
}
_CHOSEN = {"jpeg": ("JPEG", "jpg"), "png": ("PNG", "png"), "webp": ("WEBP", "webp")}


class ResultTooLarge(Exception):
    """The archive grew past the size a result may have."""


def centered_box(width: int, height: int, ratio: float) -> Box:
    """The largest box of width / height = ratio in the middle of the picture."""
    if width / height > ratio:  # picture wider than the box: full height
        share = ratio * height / width
        return ((1 - share) / 2, 0.0, (1 + share) / 2, 1.0)
    share = width / ratio / height
    return (0.0, (1 - share) / 2, 1.0, (1 + share) / 2)


def crop_picture(
    picture: Image.Image,
    box: Box | None,
    ratio: float | None = None,
    size: tuple[int, int] | None = None,
) -> Image.Image:
    """Cut the box (or, without one, the centred box of the ratio or of the size's shape)
    and, with a size, bring the result to exactly that many pixels."""
    w, h = picture.size
    if box is None:
        shape = size[0] / size[1] if size else ratio
        box = centered_box(w, h, shape) if shape else (0.0, 0.0, 1.0, 1.0)
    x0, y0, x1, y1 = box
    # Never an empty picture, even from a box with no area at an edge.
    left, top = min(round(min(x0, x1) * w), w - 1), min(round(min(y0, y1) * h), h - 1)
    right = max(left + 1, round(max(x0, x1) * w))
    bottom = max(top + 1, round(max(y0, y1) * h))
    out = picture.crop((left, top, min(right, w), min(bottom, h)))
    if size:
        out = out.resize(size, Image.Resampling.LANCZOS)
    return out


def _encode(picture: Image.Image, pil_format: str) -> bytes:
    if pil_format == "JPEG" and picture.mode == "RGBA":  # JPEG has no transparency: white
        flat = Image.new("RGB", picture.size, "white")
        flat.paste(picture, mask=picture.getchannel("A"))
        picture = flat
    out = io.BytesIO()
    if pil_format == "JPEG":
        picture.convert("RGB").save(out, "JPEG", quality=92, optimize=True)
    elif pil_format == "WEBP":
        picture.save(out, "WEBP", quality=90, method=2)  # method 4+ is minutes on big pictures
    else:
        picture.save(out, "PNG", compress_level=6)
    return out.getvalue()


def _unique(name: str, used: set[str]) -> str:
    stem, dot, ext = name.rpartition(".")
    candidate, n = name, 1
    while candidate in used:
        n += 1
        candidate = f"{stem} ({n}){dot}{ext}"
    used.add(candidate)
    return candidate


def write_zip(
    items: Iterable[tuple[str, str, Image.Image]],
    fmt: Format,
    target: PurePath | str,
    max_bytes: int | None = None,
) -> None:
    """Pack (file name, media type, cropped picture) one at a time into a file: a picture is
    encoded and written before the next one is made, so memory does not grow with the count.
    Stops with ResultTooLarge as soon as the archive passes max_bytes."""
    used: set[str] = set()
    with zipfile.ZipFile(target, "w", zipfile.ZIP_STORED) as archive:
        for name, media_type, picture in items:
            pil_format, ext = _CHOSEN[fmt] if fmt != "same" else _SAME[media_type]
            stem = PurePath(name).stem or "image"
            data = _encode(picture, pil_format)
            del picture
            archive.writestr(_unique(f"{stem}_cropped.{ext}", used), data)
            if max_bytes is not None and os.path.getsize(target) > max_bytes:
                raise ResultTooLarge
