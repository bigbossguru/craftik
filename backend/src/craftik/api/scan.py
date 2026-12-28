from typing import Annotated, Literal

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict, Field

from craftik.api.deps import FileStoreDep
from craftik.api.errors import ApiError
from craftik.api.files import not_found as file_not_found
from craftik.api.jobs import JobStarted, JobStoreDep
from craftik.api.limits import OPERATION, STEP
from craftik.api.owner import OwnerDep
from craftik.imaging.a4 import A4Settings
from craftik.imaging.scan import DocumentType
from craftik.jobs.actors import SCAN_IMAGE_TYPES, scan_operation
from craftik.storage.files import FileNotFound, FileStore

router = APIRouter(prefix="/scan", tags=["scan"])

Fraction = Annotated[float, Field(ge=0, le=1)]
Corners = Annotated[list[tuple[Fraction, Fraction]], Field(min_length=4, max_length=4)]
"""Sheet corners as fractions of the photo: top-left, top-right, bottom-right, bottom-left."""


class ScanModel(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)


class Typed(ScanModel):
    document_type: DocumentType = "document"


class DetectIn(Typed):
    file_id: str


class ScanPage(ScanModel):
    file_id: str
    corners: Corners | None = None
    rotate: Literal[0, 90, 180, 270] = 0


class Enhancement(ScanModel):
    mode: Literal["color", "gray", "bw", "original"] = "color"
    strength: float = Field(default=0.6, ge=0, le=1)


class PreviewIn(ScanPage, Enhancement, Typed):
    pass


class BuildIn(Enhancement, Typed):
    pages: list[ScanPage] = Field(min_length=1, max_length=100)
    a4: A4Settings = A4Settings()


def _own_images(files: FileStore, owner: str, file_ids: list[str]) -> None:
    for file_id in file_ids:
        try:
            meta = files.get(file_id, owner)
        except FileNotFound:
            raise file_not_found() from None
        if meta.media_type not in SCAN_IMAGE_TYPES:
            raise ApiError(415, "unsupported_type", "Нужны фото: JPEG, PNG, WebP или HEIC")


def _start(jobs: JobStoreDep, owner: str, kind: str, params: dict[str, object]) -> JobStarted:
    job = jobs.create(owner, kind)
    jobs.put_params(job.id, params)
    scan_operation.send(job.id, owner, kind)
    return JobStarted(job_id=job.id)


ACCEPTED = {"status_code": status.HTTP_202_ACCEPTED, "response_model": JobStarted}


@router.post("/detect", operation_id="scan_detect", dependencies=STEP, **ACCEPTED)  # type: ignore[arg-type]
def scan_detect(
    body: DetectIn, owner: OwnerDep, files: FileStoreDep, jobs: JobStoreDep
) -> JobStarted:
    """Find the sheet on a photo; the job result holds its corners (or null)."""
    _own_images(files, owner, [body.file_id])
    return _start(jobs, owner, "scan_detect", body.model_dump(mode="json"))


@router.post("/preview", operation_id="scan_preview", dependencies=STEP, **ACCEPTED)  # type: ignore[arg-type]
def scan_preview(
    body: PreviewIn, owner: OwnerDep, files: FileStoreDep, jobs: JobStoreDep
) -> JobStarted:
    """One processed page, small, as a JPEG file."""
    _own_images(files, owner, [body.file_id])
    return _start(jobs, owner, "scan_preview", body.model_dump(mode="json"))


@router.post("/build", operation_id="scan_build", dependencies=OPERATION, **ACCEPTED)  # type: ignore[arg-type]
def scan_build(
    body: BuildIn, owner: OwnerDep, files: FileStoreDep, jobs: JobStoreDep
) -> JobStarted:
    """The A4 PDF, in order: one page per photo; cards and passports two photos to a page."""
    _own_images(files, owner, [p.file_id for p in body.pages])
    return _start(jobs, owner, "scan_build", body.model_dump(mode="json"))
