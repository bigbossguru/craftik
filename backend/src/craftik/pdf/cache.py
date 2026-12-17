"""Document structure computed by the analyze job, kept as long as the file itself."""

from datetime import timedelta

from redis import Redis


def _key(file_id: str) -> str:
    return f"structure:{file_id}"


def save_structure(redis: Redis, file_id: str, data: str, ttl: timedelta) -> None:
    redis.set(_key(file_id), data, ex=ttl)


def load_structure(redis: Redis, file_id: str) -> str | None:
    raw = redis.get(_key(file_id))
    if raw is None:
        return None
    return raw.decode() if isinstance(raw, bytes) else str(raw)
