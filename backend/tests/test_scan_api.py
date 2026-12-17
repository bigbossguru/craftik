# mypy: disallow-untyped-calls=False
# (PyMuPDF and OpenCV are only partly typed.)
import io
import json

import cv2
import dramatiq
import pillow_heif
import pymupdf
from fastapi.testclient import TestClient
from imaging.conftest import make_photo
from PIL import Image

from craftik.jobs import actors


def _jpeg() -> bytes:
    ok, data = cv2.imencode(".jpg", make_photo().image)
    assert ok
    return bytes(data)


def _heic() -> bytes:
    pillow_heif.register_heif_opener()
    out = io.BytesIO()
    Image.fromarray(cv2.cvtColor(make_photo().image, cv2.COLOR_BGR2RGB)).save(out, "HEIF")
    return out.getvalue()


def _upload(client: TestClient, data: bytes, name: str, mime: str) -> str:
    response = client.post("/api/v1/files", files={"file": (name, data, mime)})
    assert response.status_code == 201, response.text
    file_id: str = response.json()["id"]
    return file_id


def _run(client: TestClient, worker: dramatiq.Worker, path: str, body: object) -> dict[str, object]:
    started = client.post(path, json=body)
    assert started.status_code == 202, started.text
    worker.join()
    dramatiq.get_broker().join(actors.scan_operation.queue_name)
    job: dict[str, object] = client.get(f"/api/v1/jobs/{started.json()['job_id']}").json()
    return job


def test_detect_job_returns_corners(client: TestClient, worker: dramatiq.Worker) -> None:
    photo = _upload(client, _jpeg(), "a.jpg", "image/jpeg")
    job = _run(client, worker, "/api/v1/scan/detect", {"file_id": photo})
    assert job["status"] == "done", job
    corners = json.loads(job["result"]["corners"])  # type: ignore[index]
    assert len(corners) == 4 and all(0 <= v <= 1 for point in corners for v in point)


def test_build_job_makes_pdf_from_two_photos(client: TestClient, worker: dramatiq.Worker) -> None:
    jpeg = _upload(client, _jpeg(), "a.jpg", "image/jpeg")
    heic = _upload(client, _heic(), "b.heic", "image/heic")
    corners = make_photo().corners
    body = {
        "pages": [
            {"file_id": jpeg, "corners": corners},
            {"file_id": heic, "corners": None, "rotate": 90},
        ],
        "mode": "color",
        "a4": {"dpi": 150},
    }
    job = _run(client, worker, "/api/v1/scan/build", body)
    assert job["status"] == "done", job
    meta = client.get(f"/api/v1/files/{job['result_file_id']}/meta").json()
    assert meta["name"] == "Документ.pdf"
    doc = pymupdf.open("pdf", client.get(f"/api/v1/files/{meta['id']}").content)
    assert doc.page_count == 2


def test_scan_refuses_foreign_or_pdf_file(client: TestClient, worker: dramatiq.Worker) -> None:
    stranger = TestClient(client.app)
    foreign = _upload(stranger, _jpeg(), "a.jpg", "image/jpeg")
    response = client.post("/api/v1/scan/detect", json={"file_id": foreign})
    assert response.status_code == 404
    assert response.json()["code"] == "file_not_found"
    pdf = pymupdf.open()
    pdf.new_page()
    pdf_id = _upload(client, bytes(pdf.tobytes()), "a.pdf", "application/pdf")
    response = client.post("/api/v1/scan/build", json={"pages": [{"file_id": pdf_id}]})
    assert response.status_code == 415


def test_picture_that_unpacks_too_large_is_refused(
    client: TestClient, worker: dramatiq.Worker
) -> None:
    bomb = io.BytesIO()
    Image.new("L", (8000, 7000)).save(bomb, "PNG")  # a few KB, 56 megapixels
    photo = _upload(client, bomb.getvalue(), "bomb.png", "image/png")
    job = _run(client, worker, "/api/v1/scan/preview", {"file_id": photo, "corners": None})
    assert job["status"] == "failed" and job["error_code"] == "bad_image", job
