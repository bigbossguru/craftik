import io
import os
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

import fakeredis
import pytest

from craftik.storage.files import FileNotFound, FileStore, FileTooLarge, UnsupportedType
from craftik.storage.sniff import RESULT_MEDIA_TYPES

FIXTURES = Path(__file__).parent / "fixtures"
PDF = (FIXTURES / "sample.pdf").read_bytes()
MAX = 10_000_000


class Clock:
    def __init__(self) -> None:
        self.now = datetime(2026, 12, 16, 12, 0, tzinfo=UTC)

    def __call__(self) -> datetime:
        return self.now

    def advance(self, minutes: int) -> None:
        self.now += timedelta(minutes=minutes)


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def store(tmp_path: Path, redis: fakeredis.FakeRedis, clock: Clock) -> FileStore:
    return FileStore(tmp_path / "storage", redis, timedelta(hours=1), clock)


def _keys(redis: fakeredis.FakeRedis) -> list[bytes]:
    return list(redis.scan_iter("file:*"))


def _disk(store: FileStore) -> list[str]:
    return sorted(p.name for p in store.root.rglob("*") if p.is_file())


def test_save_and_get(store: FileStore) -> None:
    meta = store.save("owner", "a.pdf", io.BytesIO(PDF), MAX)
    assert meta.media_type == "application/pdf"
    assert meta.size == len(PDF)
    assert meta.name == "a.pdf"
    assert store.path(meta).read_bytes() == PDF
    assert meta.expires_at - meta.created_at == timedelta(hours=1)
    assert store.get(meta.id, "owner") == meta


def test_ids_are_random_and_long(store: FileStore) -> None:
    a = store.save("owner", "a.pdf", io.BytesIO(PDF), MAX)
    b = store.save("owner", "a.pdf", io.BytesIO(PDF), MAX)
    assert a.id != b.id
    assert len(a.id) >= 22


def test_get_other_owner_is_not_found(store: FileStore) -> None:
    meta = store.save("owner", "a.pdf", io.BytesIO(PDF), MAX)
    with pytest.raises(FileNotFound):
        store.get(meta.id, "someone-else")


def test_get_extends_expiry(store: FileStore, clock: Clock) -> None:
    meta = store.save("owner", "a.pdf", io.BytesIO(PDF), MAX)
    clock.advance(30)
    again = store.get(meta.id, "owner")
    assert again.expires_at == clock.now + timedelta(hours=1)


def test_expired_is_not_found(store: FileStore, clock: Clock) -> None:
    meta = store.save("owner", "a.pdf", io.BytesIO(PDF), MAX)
    clock.advance(61)
    with pytest.raises(FileNotFound):
        store.get(meta.id, "owner")


def test_too_large_leaves_nothing(store: FileStore, redis: fakeredis.FakeRedis) -> None:
    with pytest.raises(FileTooLarge):
        store.save("owner", "a.pdf", io.BytesIO(PDF), 10)
    assert _disk(store) == []
    assert _keys(redis) == []


def test_too_large_across_chunks_leaves_nothing(store: FileStore) -> None:
    big = PDF + b"\0" * (3 * 1024 * 1024)
    with pytest.raises(FileTooLarge):
        store.save("owner", "a.pdf", io.BytesIO(big), 2 * 1024 * 1024)
    assert _disk(store) == []


def test_unsupported_leaves_nothing(store: FileStore, redis: fakeredis.FakeRedis) -> None:
    with pytest.raises(UnsupportedType):
        store.save("owner", "a.txt", io.BytesIO(b"hello world"), MAX)
    assert _disk(store) == []
    assert _keys(redis) == []


def test_meta_without_disk_file_is_not_found(store: FileStore) -> None:
    meta = store.save("owner", "a.pdf", io.BytesIO(PDF), MAX)
    store.path(meta).unlink()
    with pytest.raises(FileNotFound):
        store.get(meta.id, "owner")


def test_delete(store: FileStore, redis: fakeredis.FakeRedis) -> None:
    meta = store.save("owner", "a.pdf", io.BytesIO(PDF), MAX)
    store.delete(meta.id, "owner")
    assert _disk(store) == []
    assert _keys(redis) == []
    with pytest.raises(FileNotFound):
        store.get(meta.id, "owner")


def test_delete_other_owner_is_not_found(store: FileStore) -> None:
    meta = store.save("owner", "a.pdf", io.BytesIO(PDF), MAX)
    with pytest.raises(FileNotFound):
        store.delete(meta.id, "someone-else")
    assert store.get(meta.id, "owner").id == meta.id


def test_unknown_id_is_not_found(store: FileStore) -> None:
    with pytest.raises(FileNotFound):
        store.get("../../etc/passwd", "owner")


def test_purge_expired(store: FileStore, clock: Clock) -> None:
    old = store.save("owner", "old.pdf", io.BytesIO(PDF), MAX)
    clock.advance(40)
    fresh = store.save("owner", "new.pdf", io.BytesIO(PDF), MAX)
    clock.advance(30)
    assert store.purge_expired() == 1
    assert _disk(store) == [fresh.id]
    with pytest.raises(FileNotFound):
        store.get(old.id, "owner")


def test_purge_orphans(store: FileStore, redis: fakeredis.FakeRedis, clock: Clock) -> None:
    meta = store.save("owner", "a.pdf", io.BytesIO(PDF), MAX)
    redis.delete(f"file:{meta.id}")
    stale_tmp = store.root / ".tmp" / "stale"
    stale_tmp.write_bytes(b"partial")
    old = (clock.now - timedelta(hours=2)).timestamp()
    os.utime(stale_tmp, (old, old))
    assert store.purge_expired() == 1
    assert _disk(store) == []


def test_purge_during_save_keeps_the_new_file(
    store: FileStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_replace = os.replace

    def replace_then_purge(src: str, dst: str) -> None:
        real_replace(src, dst)
        store.purge_expired()  # the cleaner runs right after the file lands

    monkeypatch.setattr("craftik.storage.files.os.replace", replace_then_purge)
    meta = store.save("owner", "a.pdf", io.BytesIO(PDF), MAX)
    assert store.get(meta.id, "owner").id == meta.id


def _zip() -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        archive.writestr("a.txt", "hello")
    return out.getvalue()


def test_zip_is_stored_only_as_a_result(store: FileStore) -> None:
    with pytest.raises(UnsupportedType):
        store.save("owner", "upload.zip", io.BytesIO(_zip()), MAX)
    meta = store.save("owner", "out.zip", io.BytesIO(_zip()), MAX, allowed=RESULT_MEDIA_TYPES)
    assert meta.media_type == "application/zip"
