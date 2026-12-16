from fastapi.testclient import TestClient

from craftik.api.owner import OWNER_COOKIE


def test_session_sets_owner_cookie_once(client: TestClient) -> None:
    first = client.get("/api/v1/session")
    assert first.status_code == 204
    assert OWNER_COOKIE in first.headers["set-cookie"]
    assert "set-cookie" not in client.get("/api/v1/session").headers
