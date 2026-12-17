import io

import numpy as np
import pytest
from PIL import Image

from craftik.imaging import gif
from craftik.imaging.gif import GifSettings, build_gif


def _solid(color: str, size: tuple[int, int] = (400, 300)) -> Image.Image:
    return Image.new("RGB", size, color)


def _px(frame: Image.Image, x: int, y: int) -> tuple[int, ...]:
    pixel = frame.getpixel((x, y))
    assert isinstance(pixel, tuple)
    return pixel


def _frames(data: bytes) -> list[Image.Image]:
    gif = Image.open(io.BytesIO(data))
    frames = []
    for n in range(getattr(gif, "n_frames", 1)):
        gif.seek(n)
        frame = gif.convert("RGBA")
        frame.info = dict(gif.info)
        frames.append(frame)
    return frames


def test_boomerang_delays_and_repeats() -> None:
    frames = [(_solid("red"), None), (_solid("lime"), 800), (_solid("blue"), None)]
    data = build_gif(frames, GifSettings(delay_ms=300, repeat=3, direction="boomerang"))
    out = _frames(data)
    assert [_px(f, 10, 10)[:3] for f in out] == [
        (255, 0, 0),
        (0, 255, 0),
        (0, 0, 255),
        (0, 255, 0),
    ]
    assert [f.info["duration"] for f in out] == [300, 800, 300, 800]
    assert Image.open(io.BytesIO(data)).info["loop"] == 2  # three plays

    forever = build_gif(frames[:2], GifSettings(repeat=0))
    assert Image.open(io.BytesIO(forever)).info["loop"] == 0
    once = build_gif(frames[:2], GifSettings(repeat=1))
    assert "loop" not in Image.open(io.BytesIO(once)).info


def test_frames_of_any_size_share_the_first_frames_shape() -> None:
    frames = [(_solid("red", (400, 300)), None), (_solid("blue", (300, 400)), None)]
    padded = _frames(build_gif(frames, GifSettings(width=200, fit="pad", background="#ffffff")))
    assert {f.size for f in padded} == {(200, 150)}
    assert _px(padded[1], 2, 75)[:3] == (255, 255, 255)  # side bar of the portrait frame
    cropped = _frames(build_gif(frames, GifSettings(width=200, fit="crop")))
    assert _px(cropped[1], 2, 75)[:3] == (0, 0, 255)  # the portrait fills the frame


def test_transparent_background_stays_transparent() -> None:
    picture = Image.new("RGBA", (200, 100), (0, 0, 0, 0))
    picture.paste((200, 30, 30, 255), (0, 0, 100, 100))
    data = build_gif(
        [(picture, None), (picture, None)], GifSettings(width=200, background="transparent")
    )
    first = _frames(data)[0]
    assert _px(first, 150, 50)[3] == 0
    assert _px(first, 50, 50)[3] == 255


def test_smaller_quality_gives_a_smaller_file() -> None:
    rng = np.random.default_rng(1)
    gradient = np.linspace(0, 255, 400, dtype=np.uint8)[None, :, None].repeat(300, 0).repeat(3, 2)
    frames = []
    for _ in range(4):
        noise = rng.integers(-40, 40, gradient.shape)
        frames.append((Image.fromarray(np.clip(gradient + noise, 0, 255).astype(np.uint8)), None))
    high = build_gif(frames, GifSettings(width=400, quality="high"))
    small = build_gif(frames, GifSettings(width=400, quality="small"))
    assert len(small) < len(high) * 0.8


def test_many_large_frames_are_scaled_into_the_pixel_budget(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(gif, "PIXEL_BUDGET", 10 * 100 * 75)
    frames = [(_solid("red" if n % 2 else "blue"), None) for n in range(10)]  # 400 x 300
    out = _frames(build_gif(frames, GifSettings(width=400), count=10))
    assert len(out) == 10 and {f.size for f in out} == {(100, 75)}
