import filetype

SNIFF_BYTES = 262

ALLOWED_MEDIA_TYPES: frozenset[str] = frozenset(
    {
        "application/pdf",
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/heic",
        "image/gif",
    }
)


RESULT_MEDIA_TYPES: frozenset[str] = ALLOWED_MEDIA_TYPES | {"application/zip"}
"""What the tools may produce: archives come out, but are never taken in."""


def detect_media_type(head: bytes, allowed: frozenset[str] = ALLOWED_MEDIA_TYPES) -> str | None:
    """Media type from the file signature (never the extension); None if not allowed."""
    kind = filetype.guess(head[:SNIFF_BYTES])
    if kind is None or kind.mime not in allowed:
        return None
    mime: str = kind.mime
    return mime
