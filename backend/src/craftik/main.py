from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import timedelta

import dramatiq
from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from redis import Redis

from craftik.api import files, health, images, jobs, pdf, scan, session
from craftik.api.body_limit import BodyLimitMiddleware
from craftik.api.errors import install_error_handlers
from craftik.api.metrics import serve_metrics, track_requests
from craftik.jobs.store import JobStore
from craftik.settings import Settings, load_settings
from craftik.storage.files import FileStore


def create_app(settings: Settings | None = None, redis: Redis | None = None) -> FastAPI:
    settings = settings or load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.file_store.purge_expired()
        metrics = (
            serve_metrics(app.state.redis, settings.metrics_port) if settings.metrics_port else None
        )
        worker = None
        if settings.inline_worker:
            # Development and e2e only: production runs workers in their own container.
            worker = dramatiq.Worker(dramatiq.get_broker(), worker_threads=2)
            worker.start()
        yield
        if worker is not None:
            worker.stop()
        if metrics is not None:
            metrics.shutdown()

    app = FastAPI(title="Craftik API", version="0.1.0", lifespan=lifespan)
    app.state.settings = settings
    app.state.redis = redis if redis is not None else Redis.from_url(settings.valkey_url)
    app.state.file_store = FileStore(
        settings.storage_dir, app.state.redis, timedelta(seconds=settings.file_ttl_seconds)
    )
    app.state.job_store = JobStore(app.state.redis, timedelta(seconds=settings.file_ttl_seconds))
    install_error_handlers(app)
    app.middleware("http")(track_requests)
    app.add_middleware(
        BodyLimitMiddleware,
        max_bytes=lambda: settings.max_upload_bytes + files.MULTIPART_OVERHEAD,
    )
    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["*"],
            allow_headers=["*"],
        )

    api = APIRouter(prefix="/api/v1")
    api.include_router(health.router)
    api.include_router(session.router)
    api.include_router(files.router)
    api.include_router(jobs.router)
    api.include_router(pdf.router)
    api.include_router(scan.router)
    api.include_router(images.router)
    app.include_router(api)
    return app


app = create_app()
