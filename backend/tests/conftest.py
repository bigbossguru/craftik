import os
from collections.abc import Iterator
from pathlib import Path

import dramatiq
import fakeredis
import pytest

os.environ.setdefault("CRAFTIK_BROKER", "stub")
from dramatiq.brokers.stub import StubBroker
from fastapi.testclient import TestClient

from craftik.jobs import actors
from craftik.jobs.actors import JobContext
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


@pytest.fixture
def worker(client: TestClient) -> Iterator[dramatiq.Worker]:
    broker = dramatiq.get_broker()
    assert isinstance(broker, StubBroker)
    broker.flush_all()
    state = client.app.state  # type: ignore[attr-defined]
    actors.set_context(JobContext(files=state.file_store, jobs=state.job_store))
    w = dramatiq.Worker(broker, worker_timeout=100)
    w.start()
    yield w
    w.stop()
    actors.set_context(None)
