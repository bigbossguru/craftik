import io
from datetime import UTC, datetime, timedelta
from pathlib import Path

import fakeredis
from fastapi.testclient import TestClient

from craftik.main import create_app
from craftik.settings import Settings
from craftik.storage.cleanup import run_once
from craftik.storage.files import FileStore

PDF = (Path(__file__).parent / "fixtures" / "sample.pdf").read_bytes()


def test_run_once_purges(tmp_path: Path, redis: fakeredis.FakeRedis) -> None:
    now = [datetime(2026, 12, 16, tzinfo=UTC)]
    store = FileStore(tmp_path, redis, timedelta(hours=1), lambda: now[0])
    store.save("owner", "a.pdf", io.BytesIO(PDF), 10_000_000)
    now[0] += timedelta(hours=2)
    assert run_once(store) == 1
    assert [p for p in tmp_path.iterdir() if p.is_file()] == []


def test_startup_purges_orphans(settings: Settings, redis: fakeredis.FakeRedis) -> None:
    settings.storage_dir.mkdir(parents=True)
    orphan = settings.storage_dir / ("x" * 22)
    orphan.write_bytes(PDF)
    with TestClient(create_app(settings, redis)):
        assert not orphan.exists()
