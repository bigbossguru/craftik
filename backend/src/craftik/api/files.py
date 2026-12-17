from datetime import datetime
from pathlib import PurePosixPath

from fastapi import APIRouter, Response, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel

from craftik.api.deps import FileStoreDep, SettingsDep
from craftik.api.errors import ApiError
from craftik.api.limits import UPLOAD
from craftik.api.owner import OwnerDep
from craftik.storage.files import FileMeta, FileNotFound, FileTooLarge, UnsupportedType

router = APIRouter(prefix="/files", tags=["files"])

MAX_NAME_LENGTH = 255
MULTIPART_OVERHEAD = 64 * 1024


class FileOut(BaseModel):
    id: str
    name: str
    media_type: str
    size: int
    expires_at: datetime

    @classmethod
    def of(cls, meta: FileMeta) -> "FileOut":
        return cls.model_validate(meta, from_attributes=True)


def not_found() -> ApiError:
    return ApiError(404, "file_not_found", "Файл не найден или уже удалён")


def too_large(limit: int) -> ApiError:
    return ApiError(413, "file_too_large", "Файл слишком большой", f"Максимум {limit} байт")


def clean_name(raw: str | None) -> str:
    """Keep only the last path component: the name is shown to the user, never used as a path."""
    name = PurePosixPath((raw or "").replace("\\", "/")).name.strip()
    return name[:MAX_NAME_LENGTH] or "file"


@router.post(
    "",
    operation_id="upload_file",
    dependencies=UPLOAD,
    status_code=status.HTTP_201_CREATED,
    response_model=FileOut,
)
def upload_file(
    file: UploadFile, owner: OwnerDep, store: FileStoreDep, settings: SettingsDep
) -> FileOut:
    try:
        meta = store.save(owner, clean_name(file.filename), file.file, settings.max_upload_bytes)
    except FileTooLarge:
        raise too_large(settings.max_upload_bytes) from None
    except UnsupportedType:
        raise ApiError(415, "unsupported_type", "Этот тип файла не поддерживается") from None
    if meta.media_type.startswith("image/") and meta.size > settings.max_image_bytes:
        store.delete(meta.id, owner)
        raise ApiError(
            413,
            "image_too_large",
            "Картинка слишком большая",
            f"Картинки — до {settings.max_image_bytes // 1_048_576} МБ",
        )
    return FileOut.of(meta)


@router.get("/{file_id}", operation_id="download_file", response_class=FileResponse)
def download_file(file_id: str, owner: OwnerDep, store: FileStoreDep) -> FileResponse:
    try:
        meta = store.get(file_id, owner)
    except FileNotFound:
        raise not_found() from None
    return FileResponse(store.path(meta), media_type=meta.media_type, filename=meta.name)


@router.get("/{file_id}/meta", operation_id="get_file_meta", response_model=FileOut)
def get_file_meta(file_id: str, owner: OwnerDep, store: FileStoreDep) -> FileOut:
    try:
        return FileOut.of(store.get(file_id, owner))
    except FileNotFound:
        raise not_found() from None


@router.delete("/{file_id}", operation_id="delete_file", status_code=status.HTTP_204_NO_CONTENT)
def delete_file(file_id: str, owner: OwnerDep, store: FileStoreDep) -> Response:
    try:
        store.delete(file_id, owner)
    except FileNotFound:
        raise not_found() from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)
