from collections.abc import Iterator
from pathlib import Path

from fastapi.testclient import TestClient

from craftik.settings import Settings

FIXTURES = Path(__file__).parent / "fixtures"
PDF = (FIXTURES / "sample.pdf").read_bytes()


def _upload(client: TestClient, name: str = "a.pdf", data: bytes = PDF) -> dict[str, object]:
    response = client.post("/api/v1/files", files={"file": (name, data, "application/pdf")})
    assert response.status_code == 201, response.text
    body: dict[str, object] = response.json()
    return body


def test_upload_pdf_201(client: TestClient) -> None:
    body = _upload(client)
    assert set(body) == {"id", "name", "media_type", "size", "expires_at"}
    assert body["media_type"] == "application/pdf"
    assert body["size"] == len(PDF)
    assert body["name"] == "a.pdf"


def test_upload_too_large_413(client: TestClient, settings: Settings) -> None:
    settings.max_upload_bytes = 100
    response = client.post("/api/v1/files", files={"file": ("a.pdf", PDF, "application/pdf")})
    assert response.status_code == 413
    assert response.json()["code"] == "file_too_large"


def test_upload_text_415(client: TestClient) -> None:
    response = client.post("/api/v1/files", files={"file": ("a.pdf", b"hello", "application/pdf")})
    assert response.status_code == 415
    assert response.json()["code"] == "unsupported_type"


def test_download_roundtrip(client: TestClient) -> None:
    file_id = _upload(client)["id"]
    response = client.get(f"/api/v1/files/{file_id}")
    assert response.status_code == 200
    assert response.content == PDF
    assert response.headers["content-type"] == "application/pdf"


def test_download_cyrillic_name(client: TestClient, settings: Settings) -> None:
    body = _upload(client, name="../Договор №1.pdf")
    assert body["name"] == "Договор №1.pdf"
    response = client.get(f"/api/v1/files/{body['id']}")
    disposition = response.headers["content-disposition"]
    assert disposition.startswith("attachment;")
    assert "filename*=utf-8''" in disposition.lower()
    assert "%D0%94%D0%BE%D0%B3" in disposition
    stored = [p.name for p in settings.storage_dir.iterdir() if p.is_file()]
    assert stored == [body["id"]]


def test_meta(client: TestClient) -> None:
    body = _upload(client)
    response = client.get(f"/api/v1/files/{body['id']}/meta")
    assert response.status_code == 200
    assert response.json()["id"] == body["id"]


def test_other_owner_404(client: TestClient) -> None:
    file_id = _upload(client)["id"]
    stranger = TestClient(client.app)
    for response in (
        stranger.get(f"/api/v1/files/{file_id}"),
        stranger.get(f"/api/v1/files/{file_id}/meta"),
        stranger.delete(f"/api/v1/files/{file_id}"),
    ):
        assert response.status_code == 404
        assert response.json()["code"] == "file_not_found"


def test_delete_then_404(client: TestClient) -> None:
    file_id = _upload(client)["id"]
    assert client.delete(f"/api/v1/files/{file_id}").status_code == 204
    response = client.get(f"/api/v1/files/{file_id}")
    assert response.status_code == 404
    assert response.json()["code"] == "file_not_found"


def test_upload_stream_over_limit_is_cut_413(client: TestClient, settings: Settings) -> None:
    settings.max_upload_bytes = 1000
    boundary = "b0undary"
    payload = (
        (
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\n'
            f"Content-Type: application/pdf\r\n\r\n"
        ).encode()
        + PDF
        + b"\0" * 300_000
        + f"\r\n--{boundary}--\r\n".encode()
    )

    def chunks() -> Iterator[bytes]:
        for i in range(0, len(payload), 8192):
            yield payload[i : i + 8192]

    response = client.post(
        "/api/v1/files",
        content=chunks(),
        headers={"content-type": f"multipart/form-data; boundary={boundary}"},
    )
    assert response.status_code == 413
    assert response.json()["code"] == "file_too_large"
    assert [p for p in settings.storage_dir.iterdir() if p.is_file()] == []
