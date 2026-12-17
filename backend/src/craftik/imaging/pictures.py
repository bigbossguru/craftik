"""Opening user pictures safely: every tool that reads an image goes through here."""

import io

import pillow_heif
from PIL import Image, ImageOps

pillow_heif.register_heif_opener()

MAX_PIXELS = 50_000_000
"""Larger pictures are refused before decoding: a few kilobytes can unpack to gigabytes."""


class UnreadableImage(OSError):
    """Not a picture the decoder can read, or too large to unpack."""


def open_picture(data: bytes, max_side: int | None = None) -> Image.Image:
    """JPEG, PNG, WebP, HEIC or GIF (first frame), turned as the camera's EXIF says.

    RGBA if the picture has transparency, RGB otherwise. With max_side the long side is
    reduced to it (JPEG is decoded at about that size straight away)."""
    try:
        with Image.open(io.BytesIO(data)) as picture:
            if picture.width * picture.height > MAX_PIXELS:
                raise UnreadableImage("too many pixels")
            if max_side:
                picture.draft("RGB", (max_side, max_side))
            upright = ImageOps.exif_transpose(picture)
            alpha = upright.mode in ("RGBA", "LA", "PA") or "transparency" in upright.info
            mode = "RGBA" if alpha else "RGB"
            result = (
                upright
                if upright.mode == mode and upright is not picture
                else upright.convert(mode)
            )
            del upright  # one full-size copy at a time
    except Image.DecompressionBombError as error:
        raise UnreadableImage("too many pixels") from error
    if max_side:
        result.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    return result
