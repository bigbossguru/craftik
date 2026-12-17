# mypy: disallow-untyped-calls=False
# (PyMuPDF is only partly typed.)
"""Broken and hostile files: every one gets a named error, never internal_error or a dead worker."""

import io
import zipfile
from collections.abc import Callable

import dramatiq
import numpy as np
import pymupdf
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from craftik.jobs import actors


def _pdf(pages: int) -> bytes:
    doc = pymupdf.open()
    for _ in range(pages):
        doc.new_page(width=50, height=50)
    return bytes(doc.tobytes())


def _broken_pdf() -> bytes:
    return b"%PDF-1.7\n" + np.random.default_rng(0).bytes(4000)


def _zip() -> bytes:
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        archive.writestr("a.txt", "hello")
    return out.getvalue()


def _png_bomb() -> bytes:
    out = io.BytesIO()
    Image.new("L", (8000, 7000)).save(out, "PNG")  # a few KB, 56 megapixels
    return out.getvalue()


def _jpeg_lying_about_its_size() -> bytes:
    """A real 40 x 30 JPEG whose header claims 5000 x 4000: the data runs out."""
    out = io.BytesIO()
    Image.new("RGB", (40, 30), "red").save(out, "JPEG")
    data = bytearray(out.getvalue())
    sof = data.index(b"\xff\xc0")
    data[sof + 5 : sof + 9] = (4000).to_bytes(2, "big") + (5000).to_bytes(2, "big")
    return bytes(data)


def _many_frames_gif() -> bytes:
    frames = [Image.new("P", (2, 2), n % 2) for n in range(5000)]
    out = io.BytesIO()
    frames[0].save(out, "GIF", save_all=True, append_images=frames[1:], duration=20)
    return out.getvalue()


def _big_photo() -> bytes:
    noise = np.random.default_rng(1).integers(0, 255, (3000, 3000, 3), dtype=np.uint8)
    out = io.BytesIO()
    Image.fromarray(noise).save(out, "PNG", compress_level=1)  # ~27 MB: over the 25 MB for images
    return out.getvalue()


@pytest.mark.parametrize(
    ("make", "name", "status", "code"),
    [
        (_zip, "a.pdf", 415, "unsupported_type"),
        (lambda: np.random.default_rng(2).bytes(5000), "a.heic", 415, "unsupported_type"),
        (_big_photo, "big.png", 413, "image_too_large"),
    ],
    ids=["zip-named-pdf", "garbage-heic", "photo-over-25mb"],
)
def test_refused_at_upload(
    client: TestClient, make: Callable[[], bytes], name: str, status: int, code: str
) -> None:
    response = client.post("/api/v1/files", files={"file": (name, make(), "application/pdf")})
    assert response.status_code == status and response.json()["code"] == code


def _job(client: TestClient, worker: dramatiq.Worker, path: str, body: object) -> dict[str, object]:
    started = client.post(path, json=body)
    assert started.status_code == 202, started.text
    worker.join()
    for actor in (actors.pdf_operation, actors.image_operation):
        dramatiq.get_broker().join(actor.queue_name)
    job: dict[str, object] = client.get(f"/api/v1/jobs/{started.json()['job_id']}").json()
    return job


def _upload(client: TestClient, data: bytes, name: str) -> str:
    response = client.post(
        "/api/v1/files", files={"file": (name, data, "application/octet-stream")}
    )
    assert response.status_code == 201, response.text
    file_id: str = response.json()["id"]
    return file_id


PDF_JOBS = [
    ("analyze", None),
    ("pages", {"pages": [{"index": 0}]}),
    ("protect", {"password": "secret-42"}),
]


@pytest.mark.parametrize(
    ("make", "code"),
    [(_broken_pdf, "bad_pdf"), (lambda: _pdf(501), "too_many_pages")],
    ids=["broken-pdf", "501-pages"],
)
@pytest.mark.parametrize(("kind", "body"), PDF_JOBS, ids=[k for k, _ in PDF_JOBS])
def test_pdf_jobs_name_the_problem(
    client: TestClient,
    worker: dramatiq.Worker,
    make: Callable[[], bytes],
    code: str,
    kind: str,
    body: object,
) -> None:
    file_id = _upload(client, make(), "a.pdf")
    job = _job(client, worker, f"/api/v1/pdf/{file_id}/{kind}", body)
    assert job["status"] == "failed" and job["error_code"] == code, job


@pytest.mark.parametrize(
    ("make", "name", "outcome"),
    [
        (_png_bomb, "bomb.png", "bad_image"),
        # Pillow fills the missing part with grey: a grey picture, not an error and not a crash
        (_jpeg_lying_about_its_size, "lie.jpg", "done"),
    ],
    ids=["png-bomb", "jpeg-lying-size"],
)
def test_image_jobs_name_the_problem(
    client: TestClient, worker: dramatiq.Worker, make: Callable[[], bytes], name: str, outcome: str
) -> None:
    bad = _upload(client, make(), name)
    good = _upload(client, _many_frames_gif(), "frames.gif")  # 5000 frames: only the first is read
    for path, body in [
        ("/api/v1/images/crop", {"images": [{"file_id": bad}]}),
        ("/api/v1/gif", {"frames": [{"file_id": good}, {"file_id": bad}]}),
    ]:
        job = _job(client, worker, path, body)
        assert (job["status"] if outcome == "done" else job["error_code"]) == outcome, job
    fine = _job(client, worker, "/api/v1/images/crop", {"images": [{"file_id": good}], "ratio": 1})
    assert fine["status"] == "done", fine
