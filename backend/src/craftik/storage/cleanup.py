"""Periodic removal of expired files: `python -m craftik.storage.cleanup`."""

import logging
import time
from datetime import timedelta

from redis import Redis

from craftik.settings import load_settings
from craftik.storage.files import FileStore

log = logging.getLogger(__name__)


def run_once(store: FileStore) -> int:
    return store.purge_expired()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    settings = load_settings()
    store = FileStore(
        settings.storage_dir,
        Redis.from_url(settings.valkey_url),
        timedelta(seconds=settings.file_ttl_seconds),
    )
    log.info("cleanup every %d s", settings.cleanup_interval_seconds)
    while True:
        try:
            run_once(store)
        except Exception:
            log.exception("cleanup failed")
        time.sleep(settings.cleanup_interval_seconds)


if __name__ == "__main__":
    main()
