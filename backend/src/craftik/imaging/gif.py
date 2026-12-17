"""Animated GIFs from pictures: shared or per-frame pauses, repeats, boomerang, quality."""

import io
import logging
import math
import shutil
import subprocess
from collections.abc import Iterable
from typing import Literal

import numpy as np
from PIL import Image, ImageOps
from pydantic import BaseModel, ConfigDict, Field

log = logging.getLogger(__name__)

MAX_SIDE = 1200
"""Neither side of a GIF goes past this: 200 frames of it already weigh ~300 MB in memory."""
PIXEL_BUDGET = 60_000_000
"""Frames × width × height of one GIF at most: many large frames are scaled down to fit, so
one GIF stays around 120 MB of worker memory and well inside the job's time."""
GIFSICLE_TIMEOUT_S = 120

Quality = Literal["high", "balanced", "small"]
COLORS: dict[Quality, int] = {"high": 256, "balanced": 128, "small": 64}
LOSSY: dict[Quality, int] = {"high": 0, "balanced": 30, "small": 80}


class GifSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    delay_ms: int = Field(500, ge=20, le=10_000)
    """Pause after each frame that has none of its own."""
    repeat: int = Field(0, ge=0, le=100)
    """0 — forever; N — play N times."""
    direction: Literal["forward", "boomerang"] = "forward"
    width: int = Field(480, ge=16, le=MAX_SIDE)
    fit: Literal["pad", "crop"] = "pad"
    """Frames of another shape than the first: fit inside on the background, or fill and crop."""
    background: str = Field("#ffffff", pattern=r"^(#[0-9a-fA-F]{6}|transparent)$")
    quality: Quality = "balanced"


Frame = tuple[Image.Image, int | None]
"""A picture and its own pause in milliseconds (None — the shared one)."""


def _canvas(first: Image.Image, width: int) -> tuple[int, int]:
    height = max(1, round(width * first.height / first.width))
    if height > MAX_SIDE:  # a tall first frame: keep the shape, cap the height
        width, height = max(1, round(width * MAX_SIDE / height)), MAX_SIDE
    return width, height


def _place(picture: Image.Image, size: tuple[int, int], settings: GifSettings) -> Image.Image:
    transparent = settings.background == "transparent"
    if settings.fit == "crop":
        placed = ImageOps.fit(picture, size, Image.Resampling.LANCZOS)
        return placed.convert("RGBA" if transparent else "RGB")
    fitted = ImageOps.contain(picture, size, Image.Resampling.LANCZOS).convert("RGBA")
    back = (0, 0, 0, 0) if transparent else settings.background
    canvas = Image.new("RGBA", size, back)
    canvas.alpha_composite(fitted, ((size[0] - fitted.width) // 2, (size[1] - fitted.height) // 2))
    return canvas if transparent else canvas.convert("RGB")


def _to_palette(frame: Image.Image, colors: int) -> Image.Image:
    """Palette image; with transparency, the last palette entry is the transparent one."""
    if frame.mode != "RGBA":
        return frame.quantize(colors, Image.Quantize.MEDIANCUT)
    rgb = frame.convert("RGB")
    paletted = rgb.quantize(colors - 1, Image.Quantize.MEDIANCUT)
    index = colors - 1
    pixels = np.array(paletted)
    pixels[np.array(frame.getchannel("A")) < 128] = index
    out = Image.fromarray(pixels, "P")
    palette = (paletted.getpalette() or [])[: 3 * index]
    out.putpalette(palette + [0] * (3 * (index + 1) - len(palette)))
    out.info["transparency"] = index
    return out


def build_gif(frames: Iterable[Frame], settings: GifSettings, count: int | None = None) -> bytes:
    """Frames are taken one at a time and kept only as palette images (1 byte a pixel).
    With the number of frames known, the size is reduced to keep within PIXEL_BUDGET."""
    raw = _encode(frames, settings, count)  # the frames are freed before gifsicle runs
    return optimize(raw, settings.quality)


def _fit_budget(size: tuple[int, int], count: int | None) -> tuple[int, int]:
    w, h = size
    if not count or count * w * h <= PIXEL_BUDGET:
        return size
    scale = math.sqrt(PIXEL_BUDGET / (count * w * h))
    return max(1, int(w * scale + 1e-9)), max(1, int(h * scale + 1e-9))


def _encode(frames: Iterable[Frame], settings: GifSettings, count: int | None) -> bytes:
    colors = COLORS[settings.quality]
    size: tuple[int, int] | None = None
    placed: list[Image.Image] = []
    delays: list[int] = []
    for picture, delay in frames:
        size = size or _fit_budget(_canvas(picture, settings.width), count)
        placed.append(_to_palette(_place(picture, size, settings), colors))
        delays.append(delay or settings.delay_ms)
    order = list(range(len(placed)))
    if settings.direction == "boomerang" and len(placed) > 2:
        order += range(len(placed) - 2, 0, -1)  # back again, without repeating the ends
    options: dict[str, object] = {"disposal": 2}
    if settings.repeat != 1:
        options["loop"] = max(0, settings.repeat - 1)
    out = io.BytesIO()
    placed[order[0]].save(
        out,
        "GIF",
        save_all=True,
        append_images=[placed[i] for i in order[1:]],
        duration=[delays[i] for i in order],
        **options,
    )
    placed.clear()
    return out.getvalue()


def optimize(data: bytes, quality: Quality) -> bytes:
    """gifsicle: smaller frames and, below high quality, lossy compression. Optional:
    without the program the GIF stays as Pillow made it."""
    program = shutil.which("gifsicle")
    if program is None:
        return data
    args = [program, "-O3", "--no-warnings"]
    if LOSSY[quality]:
        args.append(f"--lossy={LOSSY[quality]}")
    try:
        done = subprocess.run(
            args, input=data, capture_output=True, timeout=GIFSICLE_TIMEOUT_S, check=True
        )
    except (subprocess.SubprocessError, OSError) as error:
        log.warning("gifsicle failed: %s", type(error).__name__)
        return data
    return done.stdout if 0 < len(done.stdout) < len(data) else data
