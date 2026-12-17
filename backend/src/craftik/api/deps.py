from typing import Annotated

from fastapi import Depends, Request
from redis import Redis

from craftik.jobs.store import JobStore
from craftik.settings import Settings
from craftik.storage.files import FileStore


def get_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def get_redis(request: Request) -> Redis:
    redis: Redis = request.app.state.redis
    return redis


SettingsDep = Annotated[Settings, Depends(get_settings)]
RedisDep = Annotated[Redis, Depends(get_redis)]


def get_file_store(request: Request) -> FileStore:
    store: FileStore = request.app.state.file_store
    return store


FileStoreDep = Annotated[FileStore, Depends(get_file_store)]


def get_job_store(request: Request) -> JobStore:
    store: JobStore = request.app.state.job_store
    return store


JobStoreDep = Annotated[JobStore, Depends(get_job_store)]
