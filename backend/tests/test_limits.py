from pathlib import Path

from fastapi.testclient import TestClient

from craftik.settings import Settings

PDF = (Path(__file__).parent / "fixtures" / "sample.pdf").read_bytes()


def _upload(client: TestClient, ip: str = "203.0.113.1") -> str:
    response = client.post(
        "/api/v1/files",
        files={"file": ("a.pdf", PDF, "application/pdf")},
        headers={"CF-Connecting-IP": ip},
    )
    assert response.status_code == 201, response.text
    file_id: str = response.json()["id"]
    return file_id


def _pages(client: TestClient, file_id: str, ip: str = "203.0.113.1") -> int:
    return client.post(
        f"/api/v1/pdf/{file_id}/pages",
        json={"pages": [{"index": 0}]},
        headers={"CF-Connecting-IP": ip},
    ).status_code


def test_operations_per_ip_per_hour(client: TestClient, settings: Settings) -> None:
    settings.rate_operations_per_hour = 2
    file_id = _upload(client)
    assert [_pages(client, file_id), _pages(client, file_id)] == [202, 202]
    refused = client.post(
        f"/api/v1/pdf/{file_id}/pages",
        json={"pages": [{"index": 0}]},
        headers={"CF-Connecting-IP": "203.0.113.1"},
    )
    assert refused.status_code == 429 and refused.json()["code"] == "rate_limited"
    assert 0 < int(refused.headers["Retry-After"]) <= 3600
    # helper steps have their own, larger allowance; another address its own count
    analyze = client.post(
        f"/api/v1/pdf/{file_id}/analyze", headers={"CF-Connecting-IP": "203.0.113.1"}
    )
    assert analyze.status_code == 202
    other = TestClient(client.app)
    assert _pages(other, _upload(other, "198.51.100.7"), "198.51.100.7") == 202


def test_uploads_per_ip_per_hour(client: TestClient, settings: Settings) -> None:
    settings.rate_uploads_per_hour = 1
    _upload(client)
    response = client.post(
        "/api/v1/files",
        files={"file": ("a.pdf", PDF, "application/pdf")},
        headers={"CF-Connecting-IP": "203.0.113.1"},
    )
    assert response.status_code == 429


def test_queued_jobs_per_owner(client: TestClient, settings: Settings) -> None:
    settings.max_queued_jobs = 2  # no worker runs here: every job stays queued
    file_id = _upload(client)
    assert [_pages(client, file_id) for _ in range(3)] == [202, 202, 429]


def test_ipv6_neighbours_share_one_allowance(client: TestClient, settings: Settings) -> None:
    settings.rate_uploads_per_hour = 1
    _upload(client, "2001:db8:1:2::1")
    # another address of the same /64 (one home or one server): same bucket
    assert (
        client.post(
            "/api/v1/files",
            files={"file": ("a.pdf", PDF, "application/pdf")},
            headers={"CF-Connecting-IP": "2001:db8:1:2:abcd::99"},
        ).status_code
        == 429
    )
