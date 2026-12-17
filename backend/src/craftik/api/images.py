"""GIF maker and batch crop: start the jobs, after checking every picture is the caller's."""

from typing import Annotated, Literal

from fastapi import APIRouter, status
from pydantic import BaseModel, ConfigDict, Field

from craftik.api.deps import FileStoreDep
from craftik.api.errors import ApiError
from craftik.api.files import not_found as file_not_found
from craftik.api.jobs import JobStarted, JobStoreDep
from craftik.api.limits import OPERATION
from craftik.api.owner import OwnerDep
from craftik.imaging.gif import GifSettings
from craftik.jobs.actors import IMAGE_TYPES, image_operation
from craftik.storage.files import FileNotFound, FileStore

router = APIRouter(tags=["images"])

Fraction = Annotated[float, Field(ge=0, le=1)]
Side = Annotated[int, Field(ge=16, le=4000)]
"""Exact crop size: up to 4000 px a side keeps 50 pictures inside the job's time."""


class ImageModel(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra="forbid")


class GifFrame(ImageModel):
    file_id: str
    delay_ms: int | None = Field(default=None, ge=20, le=10_000)
    """Own pause after this frame; None — the shared one."""


class GifIn(ImageModel):
    frames: list[GifFrame] = Field(min_length=2, max_length=200)
    settings: GifSettings = GifSettings()


class CropImage(ImageModel):
    file_id: str
    box: tuple[Fraction, Fraction, Fraction, Fraction] | None = None
    """x0, y0, x1, y1 as fractions of the upright picture; None — centred by ratio or size."""


class CropIn(ImageModel):
    images: list[CropImage] = Field(min_length=1, max_length=50)
    ratio: float | None = Field(default=None, gt=0.05, lt=20)
    """Width / height of a centred box, for pictures without a box of their own."""
    size: tuple[Side, Side] | None = None
    """Exact result size in pixels: the box is cut, then brought to it."""
    format: Literal["same", "jpeg", "png", "webp"] = "same"


def _own_pictures(files: FileStore, owner: str, file_ids: list[str]) -> None:
    for file_id in file_ids:
        try:
            meta = files.get(file_id, owner)
        except FileNotFound:
            raise file_not_found() from None
        if meta.media_type not in IMAGE_TYPES:
            raise ApiError(415, "unsupported_type", "Нужны картинки: JPEG, PNG, WebP, HEIC или GIF")


def _start(jobs: JobStoreDep, owner: str, kind: str, params: dict[str, object]) -> JobStarted:
    job = jobs.create(owner, kind)
    jobs.put_params(job.id, params)
    image_operation.send(job.id, owner, kind)
    return JobStarted(job_id=job.id)


ACCEPTED = {"status_code": status.HTTP_202_ACCEPTED, "response_model": JobStarted}


@router.post("/gif", operation_id="make_gif", dependencies=OPERATION, **ACCEPTED)  # type: ignore[arg-type]
def make_gif(body: GifIn, owner: OwnerDep, files: FileStoreDep, jobs: JobStoreDep) -> JobStarted:
    """An animated GIF from the pictures, in order: «Анимация.gif»."""
    _own_pictures(files, owner, [f.file_id for f in body.frames])
    return _start(jobs, owner, "gif", body.model_dump(mode="json"))


@router.post("/images/crop", operation_id="crop_images", dependencies=OPERATION, **ACCEPTED)  # type: ignore[arg-type]
def crop_images(
    body: CropIn, owner: OwnerDep, files: FileStoreDep, jobs: JobStoreDep
) -> JobStarted:
    """Every picture cut the same way, packed into «Кадрирование.zip»."""
    _own_pictures(files, owner, [i.file_id for i in body.images])
    return _start(jobs, owner, "crop", body.model_dump(mode="json"))
