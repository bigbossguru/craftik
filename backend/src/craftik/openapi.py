"""Print the OpenAPI schema: `python -m craftik.openapi > openapi.json` (frontend client source)."""

import json
import sys

from redis import Redis

from craftik.main import create_app
from craftik.settings import Settings


def schema_json() -> str:
    settings = Settings()
    # The client is lazy: building the schema never connects to Valkey.
    app = create_app(settings, Redis.from_url(settings.valkey_url))
    return json.dumps(app.openapi(), indent=2, sort_keys=True) + "\n"


if __name__ == "__main__":
    sys.stdout.write(schema_json())
