from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from craftik.api.metrics import QUEUES

router = APIRouter(tags=["health"])

MAX_BACKLOG = 200
"""More messages than this waiting in a queue: the workers are not keeping up."""


@router.get("/health", operation_id="health")
def health() -> dict[str, str]:
    """The API process answers (for the container's own health check)."""
    return {"status": "ok"}


@router.get("/health/ready", operation_id="health_ready")
def ready(request: Request) -> JSONResponse:
    """Everything a visitor needs works: Valkey, the file storage, a worker on every queue and
    queues that are not piling up. 503 with the failing checks otherwise — for the monitor."""
    redis = request.app.state.redis
    checks: dict[str, Any] = {}
    try:
        redis.ping()
        checks["valkey"] = "ok"
    except Exception as error:
        checks["valkey"] = type(error).__name__
    try:
        probe = request.app.state.file_store.scratch()
        probe.write_bytes(b"ok")
        probe.unlink()
        checks["storage"] = "ok"
    except OSError as error:
        checks["storage"] = type(error).__name__
    if checks["valkey"] == "ok":
        missing = [q for q in QUEUES if not redis.exists(f"heartbeat:{q}")]
        checks["workers"] = "ok" if not missing else f"no worker on: {', '.join(missing)}"
        backlog = {q: int(redis.hlen(f"dramatiq:{q}.msgs")) for q in QUEUES}
        piled = [f"{q}={n}" for q, n in backlog.items() if n > MAX_BACKLOG]
        checks["queues"] = "ok" if not piled else f"backlog: {', '.join(piled)}"
    ok = all(v == "ok" for v in checks.values())
    return JSONResponse(
        {"status": "ok" if ok else "degraded", "checks": checks}, 200 if ok else 503
    )
