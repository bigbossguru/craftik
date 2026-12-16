from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from redis import Redis

from craftik.api import health
from craftik.api.errors import install_error_handlers
from craftik.settings import Settings, load_settings


def create_app(settings: Settings | None = None, redis: Redis | None = None) -> FastAPI:
    settings = settings or load_settings()
    app = FastAPI(title="Craftik API", version="0.1.0")
    app.state.settings = settings
    app.state.redis = redis if redis is not None else Redis.from_url(settings.valkey_url)
    install_error_handlers(app)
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
    app.include_router(api)
    return app


app = create_app()
