"""Status of background jobs, shared by the API (reads, SSE) and the workers (writes)."""

import json
import secrets
from datetime import UTC, datetime, timedelta
from enum import StrEnum
from typing import Any

from pydantic import BaseModel
from redis import Redis


class JobStatus(StrEnum):
    queued = "queued"
    running = "running"
    done = "done"
    failed = "failed"


TERMINAL = frozenset({JobStatus.done, JobStatus.failed})


class Job(BaseModel):
    id: str
    owner_id: str
    kind: str
    status: JobStatus = JobStatus.queued
    progress: float = 0.0
    result_file_id: str | None = None
    result: dict[str, str] | None = None
    error_code: str | None = None
    updated_at: datetime


PARAMS_TTL = timedelta(minutes=10)


class JobNotFound(Exception):
    pass


class JobStore:
    def __init__(self, redis: Redis, ttl: timedelta) -> None:
        self.redis = redis
        self.ttl = ttl

    def create(self, owner_id: str, kind: str) -> Job:
        job = Job(
            id=secrets.token_urlsafe(16),
            owner_id=owner_id,
            kind=kind,
            updated_at=datetime.now(UTC),
        )
        self._put(job)
        return job

    def get(self, job_id: str, owner_id: str) -> Job:
        job = self._load(job_id)
        if job is None or job.owner_id != owner_id:
            raise JobNotFound
        return job

    def update(self, job_id: str, **changes: Any) -> Job:
        job = self._load(job_id)
        if job is None:
            raise JobNotFound
        job = job.model_copy(update={**changes, "updated_at": datetime.now(UTC)})
        self._put(job)
        return job

    def put_params(self, job_id: str, params: dict[str, Any]) -> None:
        """Job parameters (may hold a password) live here, not in the queue message: Dramatiq
        logs and dead-letters messages. Read once, gone after PARAMS_TTL at the latest."""
        self.redis.set(f"job:{job_id}:params", json.dumps(params), ex=PARAMS_TTL)

    def take_params(self, job_id: str) -> dict[str, Any] | None:
        raw = self.redis.getdel(f"job:{job_id}:params")
        return None if raw is None else dict(json.loads(raw))

    def _load(self, job_id: str) -> Job | None:
        raw = self.redis.get(f"job:{job_id}")
        return None if raw is None else Job.model_validate_json(raw)

    def _put(self, job: Job) -> None:
        self.redis.set(f"job:{job.id}", job.model_dump_json(), ex=self.ttl)
