import io
import zipfile

import dramatiq
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from test_scan_api import _upload

from craftik.jobs import actors


def _png(color: str, size: tuple[int, int] = (120, 90)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, "PNG")
    return out.getvalue()


def _done(client: TestClient, worker: dramatiq.Worker, path: str, body: object) -> bytes:
    started = client.post(path, json=body)
    assert started.status_code == 202, started.text
    worker.join()
    dramatiq.get_broker().join(actors.image_operation.queue_name)
    job = client.get(f"/api/v1/jobs/{started.json()['job_id']}").json()
    assert job["status"] == "done", job
    return client.get(f"/api/v1/files/{job['result_file_id']}").content


def test_gif_from_two_pictures(client: TestClient, worker: dramatiq.Worker) -> None:
    frames = [
        {"file_id": _upload(client, _png(c), f"{c}.png", "image/png")} for c in ("red", "blue")
    ]
    data = _done(
        client,
        worker,
        "/api/v1/gif",
        {"frames": frames, "settings": {"width": 60, "delay_ms": 200}},
    )
    gif = Image.open(io.BytesIO(data))
    assert gif.format == "GIF" and getattr(gif, "n_frames", 1) == 2 and gif.size == (60, 45)


def test_crop_packs_every_picture(client: TestClient, worker: dramatiq.Worker) -> None:
    images = [{"file_id": _upload(client, _png("red"), "a.png", "image/png")} for _ in range(2)]
    data = _done(client, worker, "/api/v1/images/crop", {"images": images, "ratio": 1})
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        assert archive.namelist() == ["a_cropped.png", "a_cropped (2).png"]
        assert Image.open(archive.open("a_cropped.png")).size == (90, 90)


def test_someone_elses_picture_is_refused(client: TestClient) -> None:
    foreign = _upload(TestClient(client.app), _png("red"), "a.png", "image/png")
    response = client.post("/api/v1/images/crop", json={"images": [{"file_id": foreign}]})
    assert response.status_code == 404 and response.json()["code"] == "file_not_found"
    frames = [{"file_id": foreign}, {"file_id": foreign}]
    response = client.post("/api/v1/gif", json={"frames": frames})
    assert response.status_code == 404


def test_too_large_a_result_is_named(
    client: TestClient, worker: dramatiq.Worker, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(actors, "MAX_RESULT_BYTES", 200)
    images = [{"file_id": _upload(client, _png("red"), "a.png", "image/png")}]
    started = client.post("/api/v1/images/crop", json={"images": images, "format": "png"})
    worker.join()
    dramatiq.get_broker().join(actors.image_operation.queue_name)
    job = client.get(f"/api/v1/jobs/{started.json()['job_id']}").json()
    assert job["status"] == "failed" and job["error_code"] == "result_too_large", job
