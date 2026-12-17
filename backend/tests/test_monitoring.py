from pathlib import Path

import dramatiq
from fastapi.testclient import TestClient

from craftik.api.metrics import render_metrics
from craftik.jobs import actors

PDF = (Path(__file__).parent / "fixtures" / "sample.pdf").read_bytes()


def test_not_ready_without_workers(client: TestClient) -> None:
    response = client.get("/api/v1/health/ready")
    assert response.status_code == 503
    checks = response.json()["checks"]
    assert checks["valkey"] == "ok" and checks["storage"] == "ok"
    assert checks["workers"] != "ok"


def test_ready_and_counting_jobs(client: TestClient, worker: dramatiq.Worker) -> None:
    ready = client.get("/api/v1/health/ready")
    assert ready.status_code == 200, ready.json()  # the worker has checked in

    file_id = client.post(
        "/api/v1/files", files={"file": ("a.pdf", PDF, "application/pdf")}
    ).json()["id"]
    client.post(f"/api/v1/pdf/{file_id}/pages", json={"pages": [{"index": 0}]})
    client.post(f"/api/v1/pdf/{file_id}/pages", json={"pages": [{"index": 99}]})  # no such page
    worker.join()
    dramatiq.get_broker().join(actors.QUICK)

    text = render_metrics(client.app.state.redis)  # type: ignore[attr-defined]
    assert 'craftik_jobs_total{error_code="",kind="pages",status="done"} 1.0' in text
    assert 'kind="pages",status="failed"} 1.0' in text
    assert 'craftik_queue_messages{queue="pdf"}' in text
