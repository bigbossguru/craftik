# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
from pathlib import Path

import dramatiq
import pymupdf
from fastapi.testclient import TestClient

from craftik.jobs import actors

PNG = (Path(__file__).parent / "fixtures" / "sample.png").read_bytes()


def _three_pages() -> bytes:
    doc = pymupdf.open()
    for n in range(1, 4):
        doc.new_page().insert_text((72, 100), f"Page {n}", fontsize=24)
    return bytes(doc.tobytes())


def _upload(client: TestClient, data: bytes, name: str, mime: str = "application/pdf") -> str:
    response = client.post("/api/v1/files", files={"file": (name, data, mime)})
    assert response.status_code == 201
    file_id: str = response.json()["id"]
    return file_id


def _finish(client: TestClient, response_json: dict[str, str]) -> dict[str, object]:
    dramatiq.get_broker().join(actors.pdf_operation.queue_name)
    job: dict[str, object] = client.get(f"/api/v1/jobs/{response_json['job_id']}").json()
    return job


def test_pages_job_produces_new_file(client: TestClient, worker: dramatiq.Worker) -> None:
    file_id = _upload(client, _three_pages(), "Договор.pdf")
    response = client.post(
        f"/api/v1/pdf/{file_id}/pages",
        json={"pages": [{"index": 2, "rotate": 90}, {"index": 1}]},
    )
    assert response.status_code == 202
    worker.join()
    job = _finish(client, response.json())
    assert job["status"] == "done", job
    meta = client.get(f"/api/v1/files/{job['result_file_id']}/meta").json()
    assert meta["name"] == "Договор_edited.pdf"
    doc = pymupdf.open("pdf", client.get(f"/api/v1/files/{meta['id']}").content)
    assert [doc[n].get_text().strip() for n in range(doc.page_count)] == ["Page 3", "Page 2"]
    assert doc[0].rotation == 90
    assert client.get(f"/api/v1/files/{file_id}/meta").status_code == 200


def test_unlock_wrong_password_job_fails(client: TestClient, worker: dramatiq.Worker) -> None:
    file_id = _upload(client, _three_pages(), "a.pdf")
    started = client.post(f"/api/v1/pdf/{file_id}/protect", json={"password": "1234"}).json()
    worker.join()
    locked = _finish(client, started)["result_file_id"]
    started = client.post(f"/api/v1/pdf/{locked}/unlock", json={"password": "0000"}).json()
    worker.join()
    job = _finish(client, started)
    assert job["status"] == "failed"
    assert job["error_code"] == "wrong_password"
    assert "0000" not in str(job)
    redis = client.app.state.redis  # type: ignore[attr-defined]
    assert list(redis.scan_iter("job:*:params")) == []  # read once, then gone


def test_pdf_endpoint_rejects_image(client: TestClient) -> None:
    file_id = _upload(client, PNG, "a.png", "image/png")
    response = client.post(f"/api/v1/pdf/{file_id}/unlock", json={"password": "x"})
    assert response.status_code == 415
    assert response.json()["code"] == "unsupported_type"


def test_password_never_enters_the_queue(client: TestClient) -> None:
    """Queue messages are logged and dead-lettered by Dramatiq: no password in them."""
    broker = dramatiq.get_broker()
    broker.flush_all()
    file_id = _upload(client, _three_pages(), "a.pdf")
    client.post(f"/api/v1/pdf/{file_id}/protect", json={"password": "very-secret-42"})
    messages = [m for q in broker.queues.values() for m in list(q.queue)]
    assert messages
    assert all("very-secret-42" not in str(m) for m in messages)
    broker.flush_all()


def test_pdf_endpoints_refuse_another_users_file(client: TestClient) -> None:
    file_id = _upload(client, _three_pages(), "a.pdf")
    stranger = TestClient(client.app)
    for path, body in [
        ("pages", {"pages": [{"index": 0}]}),
        ("protect", {"password": "1"}),
        ("unlock", {"password": "1"}),
    ]:
        response = stranger.post(f"/api/v1/pdf/{file_id}/{path}", json=body)
        assert response.status_code == 404
        assert response.json()["code"] == "file_not_found"


def test_analyze_then_read_structure(client: TestClient, worker: dramatiq.Worker) -> None:
    file_id = _upload(client, _three_pages(), "a.pdf")
    missing = client.get(f"/api/v1/pdf/{file_id}/structure")
    assert missing.status_code == 404
    assert missing.json()["code"] == "not_analyzed"
    started = client.post(f"/api/v1/pdf/{file_id}/analyze").json()
    worker.join()
    assert _finish(client, started)["status"] == "done"
    structure = client.get(f"/api/v1/pdf/{file_id}/structure").json()
    assert [p["spans"][0]["text"] for p in structure["pages"]] == ["Page 1", "Page 2", "Page 3"]
    assert structure["signed"] is False
    stranger = TestClient(client.app)
    assert stranger.get(f"/api/v1/pdf/{file_id}/structure").json()["code"] == "file_not_found"
