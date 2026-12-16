from collections.abc import Iterator

from starlette.requests import Request
from starlette.responses import JSONResponse
from starlette.testclient import TestClient
from starlette.types import Receive, Scope, Send

from craftik.api.body_limit import BodyLimitMiddleware

received: list[int] = []


async def reading_app(scope: Scope, receive: Receive, send: Send) -> None:
    request = Request(scope, receive)
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        received.append(total)
    await JSONResponse({"read": total})(scope, receive, send)


def _chunks(count: int, size: int) -> Iterator[bytes]:
    for _ in range(count):
        yield b"x" * size


def test_rejects_declared_oversize_before_reading() -> None:
    received.clear()
    client = TestClient(BodyLimitMiddleware(reading_app, max_bytes=1000))
    response = client.post("/", content=b"x" * 5000)
    assert response.status_code == 413
    assert response.json()["code"] == "file_too_large"
    assert received == []


def test_stops_chunked_body_mid_stream() -> None:
    received.clear()
    client = TestClient(BodyLimitMiddleware(reading_app, max_bytes=1000))
    response = client.post("/", content=_chunks(50, 100))
    assert response.status_code == 413
    assert response.json()["code"] == "file_too_large"
    assert max(received, default=0) <= 1000


def test_small_body_passes() -> None:
    client = TestClient(BodyLimitMiddleware(reading_app, max_bytes=1000))
    assert client.post("/", content=b"x" * 10).json() == {"read": 10}
