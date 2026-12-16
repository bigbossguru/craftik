from fastapi import APIRouter
from fastapi.testclient import TestClient

from craftik.api.errors import ApiError
from craftik.main import create_app
from craftik.settings import Settings


def test_api_error_is_problem_json(settings: Settings, redis: object) -> None:
    app = create_app(settings, redis)  # type: ignore[arg-type]
    router = APIRouter()

    @router.get("/boom")
    def boom() -> None:
        raise ApiError(418, "teapot", "Я чайник", "подробности")

    app.include_router(router)
    response = TestClient(app).get("/boom")

    assert response.status_code == 418
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json() == {
        "type": "about:blank",
        "title": "Я чайник",
        "status": 418,
        "detail": "подробности",
        "code": "teapot",
    }
