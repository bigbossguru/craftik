from typing import Annotated, Any, Literal

from fastapi import APIRouter, status
from pydantic import BaseModel, Field

from craftik.api.deps import FileStoreDep
from craftik.api.errors import ApiError
from craftik.api.files import not_found as file_not_found
from craftik.api.jobs import JobStarted, JobStoreDep
from craftik.api.owner import OwnerDep
from craftik.jobs.actors import pdf_operation
from craftik.storage.files import FileNotFound, FileStore

router = APIRouter(prefix="/pdf", tags=["pdf"])

Password = Annotated[str, Field(min_length=1, max_length=128)]


class PageSpec(BaseModel):
    index: int = Field(ge=0, description="Page of the original file, counted from 0.")
    rotate: Literal[0, 90, 180, 270] = 0


class EditPagesIn(BaseModel):
    pages: list[PageSpec] = Field(
        max_length=10_000,
        description="Pages of the result in order; pages not listed are deleted.",
    )


class ProtectIn(BaseModel):
    password: Password
    allow_print: bool = True
    allow_copy: bool = True


class UnlockIn(BaseModel):
    password: Password


def _start(
    files: FileStore, jobs: JobStoreDep, owner: str, file_id: str, kind: str, params: Any
) -> JobStarted:
    try:
        meta = files.get(file_id, owner)
    except FileNotFound:
        raise file_not_found() from None
    if meta.media_type != "application/pdf":
        raise ApiError(415, "unsupported_type", "Нужен PDF-файл")
    job = jobs.create(owner, kind)
    jobs.put_params(job.id, params)
    pdf_operation.send(job.id, file_id, owner, kind)
    return JobStarted(job_id=job.id)


@router.post(
    "/{file_id}/pages",
    operation_id="edit_pages",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=JobStarted,
)
def edit_pages(
    file_id: str, body: EditPagesIn, owner: OwnerDep, files: FileStoreDep, jobs: JobStoreDep
) -> JobStarted:
    return _start(files, jobs, owner, file_id, "pages", body.model_dump())


@router.post(
    "/{file_id}/protect",
    operation_id="protect_pdf",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=JobStarted,
)
def protect_pdf(
    file_id: str, body: ProtectIn, owner: OwnerDep, files: FileStoreDep, jobs: JobStoreDep
) -> JobStarted:
    return _start(files, jobs, owner, file_id, "protect", body.model_dump())


@router.post(
    "/{file_id}/unlock",
    operation_id="unlock_pdf",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=JobStarted,
)
def unlock_pdf(
    file_id: str, body: UnlockIn, owner: OwnerDep, files: FileStoreDep, jobs: JobStoreDep
) -> JobStarted:
    return _start(files, jobs, owner, file_id, "unlock", body.model_dump())
