"""Load test: visitors doing what Craftik is for, against a running stack (docker compose).

    uv run locust -f tools/loadtest.py --headless -u 30 -r 3 -t 5m --host http://localhost:8000

Every visitor has its own cookie and its own address (CF-Connecting-IP, as Cloudflare sends),
so the per-IP limits apply as in production. Besides HTTP requests, Locust reports
"job <kind>": from starting a job to its result, the time a person actually waits.
"""

import io
import random
import time
from pathlib import Path

from locust import HttpUser, between, events, task
from PIL import Image

FIXTURES = Path(__file__).resolve().parents[2] / "frontend" / "e2e" / "fixtures"
PDF = (FIXTURES / "five-pages.pdf").read_bytes()


def _phone_photo() -> bytes:
    """What the browser uploads from a phone: the photo shrunk to 3508 px, JPEG."""
    picture = Image.open(FIXTURES / "doc-photo.jpg").convert("RGB")
    picture = picture.resize((3508, round(3508 * picture.height / picture.width)))
    out = io.BytesIO()
    picture.save(out, "JPEG", quality=90)
    return out.getvalue()


PHOTO = _phone_photo()
FRAMES = [(FIXTURES / f"frame-{n}.png").read_bytes() for n in (1, 2, 3)]
JOB_TIMEOUT_S = 180


class Visitor(HttpUser):
    wait_time = between(2, 8)

    def on_start(self) -> None:
        ip = f"198.51.{random.randint(0, 255)}.{random.randint(1, 254)}"
        self.client.headers["CF-Connecting-IP"] = ip

    def _upload(self, data: bytes, name: str, mime: str) -> str:
        with self.client.post(
            "/api/v1/files", files={"file": (name, data, mime)}, name="upload", catch_response=True
        ) as r:
            if r.status_code != 201:
                r.failure(f"{r.status_code} {r.text[:120]}")
                raise RuntimeError("upload failed")
            return str(r.json()["id"])

    def _job(self, kind: str, path: str, body: object | None = None) -> dict[str, object]:
        """Start a job and wait for it like the page does; report the wait as 'job <kind>'."""
        started = time.perf_counter()
        r = self.client.post(path, json=body, name=f"start {kind}")
        if r.status_code != 202:
            raise RuntimeError(f"{kind}: {r.status_code}")
        job_id = r.json()["job_id"]
        while time.perf_counter() - started < JOB_TIMEOUT_S:
            job: dict[str, object] = self.client.get(
                f"/api/v1/jobs/{job_id}", name="job status"
            ).json()
            if job["status"] in ("done", "failed"):
                events.request.fire(
                    request_type="JOB",
                    name=f"job {kind}",
                    response_time=(time.perf_counter() - started) * 1000,
                    response_length=0,
                    exception=None if job["status"] == "done" else RuntimeError(job["error_code"]),
                    context={},
                )
                return job
            time.sleep(0.5)
        events.request.fire(
            request_type="JOB",
            name=f"job {kind}",
            response_time=JOB_TIMEOUT_S * 1000,
            response_length=0,
            exception=TimeoutError(kind),
            context={},
        )
        raise RuntimeError(f"{kind}: timed out")

    def _download(self, job: dict[str, object]) -> None:
        if job.get("result_file_id"):
            self.client.get(f"/api/v1/files/{job['result_file_id']}", name="download")

    @task(3)
    def pages_of_a_pdf(self) -> None:
        file_id = self._upload(PDF, "five-pages.pdf", "application/pdf")
        body = {"pages": [{"index": 2, "rotate": 90}, {"index": 0}, {"index": 4}]}
        self._download(self._job("pages", f"/api/v1/pdf/{file_id}/pages", body))

    @task(2)
    def photos_to_pdf(self) -> None:
        pages = []
        for _ in range(3):  # three photographed pages, as the photo screen does them
            file_id = self._upload(PHOTO, "photo.jpg", "image/jpeg")
            found = self._job("scan_detect", "/api/v1/scan/detect", {"file_id": file_id})
            corners = found.get("result") or {}
            page = {"file_id": file_id}
            self._job("scan_preview", "/api/v1/scan/preview", {**page, "mode": "color"})
            pages.append(page | ({"corners": None} if not corners else {}))
        self._download(self._job("scan_build", "/api/v1/scan/build", {"pages": pages}))

    @task(1)
    def gif(self) -> None:
        frames = [{"file_id": self._upload(f, "frame.png", "image/png")} for f in FRAMES]
        body = {"frames": frames, "settings": {"direction": "boomerang", "width": 480}}
        self._download(self._job("gif", "/api/v1/gif", body))
