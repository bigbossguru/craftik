from pathlib import Path

import pytest

from craftik.storage.sniff import ALLOWED_MEDIA_TYPES, detect_media_type

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("sample.pdf", "application/pdf"),
        ("sample.jpg", "image/jpeg"),
        ("sample.png", "image/png"),
        ("sample.webp", "image/webp"),
        ("sample.gif", "image/gif"),
        ("sample.heic", "image/heic"),
    ],
)
def test_detects_allowed(name: str, expected: str) -> None:
    head = (FIXTURES / name).read_bytes()[:262]
    assert detect_media_type(head) == expected
    assert expected in ALLOWED_MEDIA_TYPES


def test_rejects_renamed_text() -> None:
    assert detect_media_type(b"hello") is None


def test_rejects_zip() -> None:
    assert detect_media_type(b"PK\x03\x04" + b"\x00" * 100) is None
