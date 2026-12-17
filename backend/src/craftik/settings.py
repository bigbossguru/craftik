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
    cookie_secure: bool = True
    cors_origins: list[str] = []
    cleanup_interval_seconds: int = 300
    broker: Literal["redis", "stub"] = "redis"
    fonts_dir: Path = Path("fonts")
    inline_worker: bool = False


@lru_cache
def load_settings() -> Settings:
    return Settings()
