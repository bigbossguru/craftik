from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="CRAFTIK_")

    storage_dir: Path = Path("storage")
    file_ttl_seconds: int = 3600
    valkey_url: str = "redis://localhost:6379/0"
    max_upload_bytes: int = 94_371_840
    max_image_bytes: int = 26_214_400
    """Pictures: 25 MB (a phone photo is 3–12 MB); PDFs get max_upload_bytes."""
    cookie_secure: bool = True
    cors_origins: list[str] = []
    cleanup_interval_seconds: int = 300
    broker: Literal["redis", "stub"] = "redis"
    fonts_dir: Path = Path("fonts")
    inline_worker: bool = False
    # Abuse limits (docs/FEATURES.md 7.9). An operation makes a result (edit, pages, password,
    # PDF from photos, GIF, crop); a step helps along the way (analysis, sheet search, preview).
    rate_operations_per_hour: int = 60
    rate_steps_per_hour: int = 6000
    rate_uploads_per_hour: int = 600
    max_queued_jobs: int = 20
    metrics_port: int | None = None
    """Prometheus metrics on this port (the API container sets 9100), inside the Docker network."""


@lru_cache
def load_settings() -> Settings:
    return Settings()
