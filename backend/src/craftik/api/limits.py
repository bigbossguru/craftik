"""Abuse limits: requests per IP per hour (fixed one-hour windows in Valkey) and jobs waiting
per owner. Cloudflare's own rules sit in front of these (docs/FEATURES.md 7.9)."""

import ipaddress
import time
from typing import Literal

from fastapi import Depends, Request

from craftik.api.deps import JobStoreDep, RedisDep, SettingsDep
from craftik.api.errors import ApiError
from craftik.api.owner import OwnerDep

Bucket = Literal["operations", "steps", "uploads"]
WINDOW = 3600


def client_ip(request: Request) -> str:
    """The visitor's address. The API is reachable only through the Cloudflare tunnel (it listens
    on localhost), so CF-Connecting-IP is Cloudflare's; without it, the connection's address."""
    forwarded = request.headers.get("cf-connecting-ip", "").strip()
    raw = forwarded or (request.client.host if request.client else "")
    try:
        address = ipaddress.ip_address(raw)
    except ValueError:
        return "unknown"
    if address.version == 6:
        # A home or a server holds a whole /64: count it as one visitor.
        return str(ipaddress.ip_network(f"{address}/64", strict=False))
    return str(address)


def _too_many(retry_after: int, detail: str) -> ApiError:
    return ApiError(
        429,
        "rate_limited",
        "Слишком много запросов",
        detail,
        headers={"Retry-After": str(max(1, retry_after))},
    )


def _count(request: Request, redis: RedisDep, bucket: Bucket, limit: int) -> None:
    now = int(time.time())
    window = now // WINDOW
    key = f"rate:{bucket}:{client_ip(request)}:{window}"
    pipe = redis.pipeline()
    pipe.incr(key)
    pipe.expire(key, WINDOW + 60)
    count = int(pipe.execute()[0])
    if count > limit:
        raise _too_many((window + 1) * WINDOW - now, "Лимит на час исчерпан")


def _queue(owner: str, jobs: JobStoreDep, settings: SettingsDep) -> None:
    if jobs.active_count(owner) >= settings.max_queued_jobs:
        raise _too_many(30, "Дождитесь, пока закончатся уже запущенные задачи")


def operation(
    request: Request, redis: RedisDep, settings: SettingsDep, owner: OwnerDep, jobs: JobStoreDep
) -> None:
    _count(request, redis, "operations", settings.rate_operations_per_hour)
    _queue(owner, jobs, settings)


def step(
    request: Request, redis: RedisDep, settings: SettingsDep, owner: OwnerDep, jobs: JobStoreDep
) -> None:
    _count(request, redis, "steps", settings.rate_steps_per_hour)
    _queue(owner, jobs, settings)


def upload(request: Request, redis: RedisDep, settings: SettingsDep) -> None:
    _count(request, redis, "uploads", settings.rate_uploads_per_hour)


OPERATION = [Depends(operation)]
STEP = [Depends(step)]
UPLOAD = [Depends(upload)]
