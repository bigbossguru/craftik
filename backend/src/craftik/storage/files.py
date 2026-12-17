"""Uploaded and produced files: bytes on disk, metadata in Valkey, limited lifetime."""

import logging
import os
import re
import secrets
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import BinaryIO

from pydantic import BaseModel
from redis import Redis

from craftik.storage.sniff import ALLOWED_MEDIA_TYPES, detect_media_type

log = logging.getLogger(__name__)

CHUNK_SIZE = 1024 * 1024
META_GRACE = timedelta(minutes=5)
_ID_RE = re.compile(r"^[A-Za-z0-9_-]{22}$")


def utcnow() -> datetime:
    return datetime.now(UTC)


class FileMeta(BaseModel):
    id: str
    owner_id: str
    name: str
    media_type: str
    size: int
    created_at: datetime
    expires_at: datetime


class FileNotFound(Exception):
    """Missing, expired or owned by someone else: deliberately indistinguishable."""


class FileTooLarge(Exception):
    pass


class UnsupportedType(Exception):
    pass


class FileStore:
    def __init__(
        self,
        root: Path,
        redis: Redis,
        ttl: timedelta,
        clock: Callable[[], datetime] = utcnow,
    ) -> None:
        self.root = root
        self.redis = redis
        self.ttl = ttl
        self.clock = clock
        self._tmp = root / ".tmp"
        self._tmp.mkdir(parents=True, exist_ok=True)

    def scratch(self) -> Path:
        """A path for a large result being built on the storage volume (not in memory);
        the caller removes it, and the hourly purge of partial files catches leftovers."""
        return self._tmp / f"scratch-{secrets.token_urlsafe(16)}"

    def save(
        self,
        owner_id: str,
        name: str,
        source: BinaryIO,
        max_bytes: int,
        allowed: frozenset[str] = ALLOWED_MEDIA_TYPES,
    ) -> FileMeta:
        file_id = secrets.token_urlsafe(16)
        tmp_path = self._tmp / file_id
        try:
            size, media_type = self._write(source, tmp_path, max_bytes, allowed)
            now = self.clock()
            meta = FileMeta(
                id=file_id,
                owner_id=owner_id,
                name=name,
                media_type=media_type,
                size=size,
                created_at=now,
                expires_at=now + self.ttl,
            )
            # Metadata first: a purge running right after the move must see a known file.
            self._put(meta)
            try:
                os.replace(tmp_path, self.root / file_id)
            except OSError:
                self.redis.delete(self._key(file_id))
                raise
        finally:
            tmp_path.unlink(missing_ok=True)
        log.info("stored file %s (%s, %d bytes)", file_id, media_type, size)
        return meta

    def get(self, file_id: str, owner_id: str) -> FileMeta:
        """Return the file's metadata and extend its lifetime: expiry counts from last use."""
        meta = self._load_owned(file_id, owner_id)
        meta.expires_at = self.clock() + self.ttl
        self._put(meta)
        return meta

    def path(self, meta: FileMeta) -> Path:
        return self.root / meta.id

    def delete(self, file_id: str, owner_id: str) -> None:
        meta = self._load_owned(file_id, owner_id)
        self._remove(meta.id)
        log.info("deleted file %s", meta.id)

    def purge_expired(self) -> int:
        """Remove expired files, files without metadata and abandoned partial uploads."""
        now = self.clock()
        purged = 0
        for entry in self.root.iterdir():
            if not entry.is_file():
                continue
            meta = self._load(entry.name)
            if meta is None or meta.expires_at <= now:
                self._remove(entry.name)
                purged += 1
        cutoff = (now - self.ttl).timestamp()
        for partial in self._tmp.iterdir():
            if partial.stat().st_mtime < cutoff:
                partial.unlink(missing_ok=True)
        if purged:
            log.info("purged %d files", purged)
        return purged

    def _write(
        self, source: BinaryIO, target: Path, max_bytes: int, allowed: frozenset[str]
    ) -> tuple[int, str]:
        size = 0
        media_type: str | None = None
        with target.open("wb") as out:
            while chunk := source.read(CHUNK_SIZE):
                if media_type is None:
                    media_type = detect_media_type(chunk, allowed)
                    if media_type is None:
                        raise UnsupportedType
                size += len(chunk)
                if size > max_bytes:
                    raise FileTooLarge
                out.write(chunk)
        if media_type is None:
            raise UnsupportedType
        return size, media_type

    def _load_owned(self, file_id: str, owner_id: str) -> FileMeta:
        meta = self._load(file_id)
        if (
            meta is None
            or meta.owner_id != owner_id
            or meta.expires_at <= self.clock()
            or not self.path(meta).is_file()
        ):
            raise FileNotFound
        return meta

    def _load(self, file_id: str) -> FileMeta | None:
        if not _ID_RE.match(file_id):
            return None
        raw = self.redis.get(self._key(file_id))
        if raw is None:
            return None
        return FileMeta.model_validate_json(raw)

    def _put(self, meta: FileMeta) -> None:
        ttl = meta.expires_at - self.clock() + META_GRACE
        self.redis.set(self._key(meta.id), meta.model_dump_json(), ex=ttl)

    def _remove(self, file_id: str) -> None:
        (self.root / file_id).unlink(missing_ok=True)
        self.redis.delete(self._key(file_id))

    @staticmethod
    def _key(file_id: str) -> str:
        return f"file:{file_id}"
