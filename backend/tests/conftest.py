import os
from collections.abc import Iterator
from pathlib import Path

import fakeredis
import pytest

os.environ.setdefault("CRAFTIK_BROKER", "stub")
from fastapi.testclient import TestClient

from craftik.main import create_app
from craftik.settings import Settings


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(storage_dir=tmp_path / "storage", cookie_secure=False)


@pytest.fixture
def redis() -> fakeredis.FakeRedis:
    return fakeredis.FakeRedis()


@pytest.fixture
def client(settings: Settings, redis: fakeredis.FakeRedis) -> Iterator[TestClient]:
    with TestClient(create_app(settings, redis)) as c:
        yield c
