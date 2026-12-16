import asyncio
from collections.abc import AsyncIterator
from typing import Annotated

from anyio import to_thread
from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel
from sse_starlette import EventSourceResponse, ServerSentEvent

from craftik.api.deps import FileStoreDep
from craftik.api.errors import ApiError
from craftik.api.files import not_found as file_not_found
from craftik.api.owner import OwnerDep
from craftik.jobs.actors import checksum_file
from craftik.jobs.store import TERMINAL, Job, JobNotFound, JobStatus, JobStore
from craftik.storage.files import FileNotFound

router = APIRouter(tags=["jobs"])

POLL_SECONDS = 0.5
HEARTBEAT_SECONDS = 20


def get_job_store(request: Request) -> JobStore:
    store: JobStore = request.app.state.job_store
    return store


JobStoreDep = Annotated[JobStore, Depends(get_job_store)]


class JobOut(BaseModel):
    id: str
    kind: str
    status: JobStatus
    progress: float
    result_file_id: str | None
    result: dict[str, str] | None
    error_code: str | None

    @classmethod
    def of(cls, job: Job) -> "JobOut":
        return cls.model_validate(job, from_attributes=True)


class JobStarted(BaseModel):
    job_id: str


def job_not_found() -> ApiError:
    return ApiError(404, "job_not_found", "Задача не найдена")


def _owned_job(jobs: JobStore, job_id: str, owner: str) -> Job:
    try:
        return jobs.get(job_id, owner)
    except JobNotFound:
        raise job_not_found() from None


@router.post(
    "/files/{file_id}/checksum",
    operation_id="start_checksum",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=JobStarted,
)
def start_checksum(
    file_id: str, owner: OwnerDep, files: FileStoreDep, jobs: JobStoreDep
) -> JobStarted:
    try:
        files.get(file_id, owner)
    except FileNotFound:
        raise file_not_found() from None
    job = jobs.create(owner, "checksum")
    checksum_file.send(job.id, file_id, owner)
    return JobStarted(job_id=job.id)


@router.get("/jobs/{job_id}", operation_id="get_job", response_model=JobOut)
def get_job(job_id: str, owner: OwnerDep, jobs: JobStoreDep) -> JobOut:
    return JobOut.of(_owned_job(jobs, job_id, owner))


@router.get("/jobs/{job_id}/events", operation_id="job_events")
async def job_events(job_id: str, owner: OwnerDep, jobs: JobStoreDep) -> EventSourceResponse:
    """Server-Sent Events: a `status` event on every change, until the job finishes."""
    first = await to_thread.run_sync(_owned_job, jobs, job_id, owner)

    async def stream() -> AsyncIterator[ServerSentEvent]:
        job, last = first, ""
        while True:
            payload = JobOut.of(job).model_dump_json()
            if payload != last:
                last = payload
                yield ServerSentEvent(data=payload, event="status")
            if job.status in TERMINAL:
                return
            await asyncio.sleep(POLL_SECONDS)
            job = await to_thread.run_sync(_owned_job, jobs, job_id, owner)

    return EventSourceResponse(stream(), ping=HEARTBEAT_SECONDS)
