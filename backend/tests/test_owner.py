from fastapi import APIRouter
from fastapi.testclient import TestClient

from craftik.api.owner import OWNER_COOKIE, OwnerDep
from craftik.main import create_app
from craftik.settings import Settings


def _client(settings: Settings, redis: object) -> TestClient:
    app = create_app(settings, redis)  # type: ignore[arg-type]
    router = APIRouter()

    @router.get("/whoami")
    def whoami(owner: OwnerDep) -> dict[str, str]:
        return {"owner": owner}

    app.include_router(router)
    return TestClient(app)


def test_owner_cookie_set_once(settings: Settings, redis: object) -> None:
    client = _client(settings, redis)

    first = client.get("/whoami")
    set_cookie = first.headers["set-cookie"]
    owner = first.json()["owner"]
    assert len(owner) >= 22
    assert f"{OWNER_COOKIE}={owner}" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "SameSite=strict" in set_cookie or "SameSite=Strict" in set_cookie
    assert "Max-Age=31536000" in set_cookie

    second = client.get("/whoami")
    assert second.json()["owner"] == owner
    assert "set-cookie" not in second.headers


def test_owner_cookie_secure_flag(settings: Settings, redis: object) -> None:
    settings.cookie_secure = True
    client = _client(settings, redis)
    assert "Secure" in client.get("/whoami").headers["set-cookie"]
