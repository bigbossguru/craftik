import hashlib
import json
from pathlib import Path

import dramatiq
from fastapi.testclient import TestClient

from craftik.jobs import actors

PDF = (Path(__file__).parent / "fixtures" / "sample.pdf").read_bytes()


def _start_checksum(client: TestClient) -> str:
    file_id = client.post(
        "/api/v1/files", files={"file": ("a.pdf", PDF, "application/pdf")}
    ).json()["id"]
    response = client.post(f"/api/v1/files/{file_id}/checksum")
    assert response.status_code == 202
    job_id: str = response.json()["job_id"]
    return job_id


def test_checksum_end_to_end(client: TestClient, worker: dramatiq.Worker) -> None:
    job_id = _start_checksum(client)
    dramatiq.get_broker().join(actors.checksum_file.queue_name)
    worker.join()
    job = client.get(f"/api/v1/jobs/{job_id}").json()
    assert job["status"] == "done"
    assert job["progress"] == 1.0
    assert job["result"] == {"sha256": hashlib.sha256(PDF).hexdigest()}
    assert "owner_id" not in job


def test_job_other_owner_404(client: TestClient, worker: dramatiq.Worker) -> None:
    job_id = _start_checksum(client)
    stranger = TestClient(client.app)
    for path in (f"/api/v1/jobs/{job_id}", f"/api/v1/jobs/{job_id}/events"):
        response = stranger.get(path)
        assert response.status_code == 404
        assert response.json()["code"] == "job_not_found"


def test_checksum_on_missing_file_404(client: TestClient) -> None:
    response = client.post("/api/v1/files/" + "x" * 22 + "/checksum")
    assert response.status_code == 404
    assert response.json()["code"] == "file_not_found"


def test_events_stream_ends_on_done(client: TestClient, worker: dramatiq.Worker) -> None:
    job_id = _start_checksum(client)
    dramatiq.get_broker().join(actors.checksum_file.queue_name)
    worker.join()
    events = []
    with client.stream("GET", f"/api/v1/jobs/{job_id}/events") as response:
        assert response.headers["content-type"].startswith("text/event-stream")
        event = None
        for line in response.iter_lines():
            if line.startswith("event:"):
                event = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                events.append((event, json.loads(line.split(":", 1)[1])))
    assert events, "stream produced no events"
    assert events[-1][0] == "status"
    assert events[-1][1]["status"] == "done"
