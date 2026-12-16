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


def detect_media_type(head: bytes) -> str | None:
    """Media type from the file signature (never the extension); None if not allowed."""
    kind = filetype.guess(head[:SNIFF_BYTES])
    if kind is None or kind.mime not in ALLOWED_MEDIA_TYPES:
        return None
    mime: str = kind.mime
    return mime
