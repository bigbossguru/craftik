"""Background job actors. Run the worker with `dramatiq craftik.jobs.actors`."""

import hashlib
import logging
from dataclasses import dataclass
from datetime import timedelta

import dramatiq
from redis import Redis

from craftik.jobs import broker as _broker  # noqa: F401  (configures the broker first)
from craftik.jobs.store import JobStatus, JobStore
from craftik.settings import load_settings
from craftik.storage.files import CHUNK_SIZE, FileNotFound, FileStore

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class JobContext:
    files: FileStore
    jobs: JobStore


_context: JobContext | None = None


def set_context(context: JobContext | None) -> None:
    """Override the stores used by actors (tests); None restores the default."""
    global _context
    _context = context


def context() -> JobContext:
    global _context
    if _context is None:
        settings = load_settings()
        redis = Redis.from_url(settings.valkey_url)
        ttl = timedelta(seconds=settings.file_ttl_seconds)
        _context = JobContext(FileStore(settings.storage_dir, redis, ttl), JobStore(redis, ttl))
    return _context


@dramatiq.actor(max_retries=0)
def checksum_file(job_id: str, file_id: str, owner_id: str) -> None:
    """Diagnostic job proving the queue end to end: SHA-256 of an uploaded file."""
    ctx = context()
    ctx.jobs.update(job_id, status=JobStatus.running, progress=0.0)
    try:
        meta = ctx.files.get(file_id, owner_id)
        digest = hashlib.sha256()
        done = 0
        with ctx.files.path(meta).open("rb") as source:
            while chunk := source.read(CHUNK_SIZE):
                digest.update(chunk)
                done += len(chunk)
                ctx.jobs.update(job_id, progress=done / max(meta.size, 1))
    except FileNotFound:
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="file_not_found")
        return
    except Exception:
        log.exception("checksum job %s failed", job_id)
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="internal_error")
        return
    ctx.jobs.update(
        job_id, status=JobStatus.done, progress=1.0, result={"sha256": digest.hexdigest()}
    )
