"""Dramatiq broker setup. Imported before any actor so actors bind to the configured broker."""

import dramatiq
from dramatiq.brokers.redis import RedisBroker
from dramatiq.brokers.stub import StubBroker

from craftik.settings import Settings, load_settings


def configure_broker(settings: Settings, broker: dramatiq.Broker | None = None) -> dramatiq.Broker:
    if broker is None:
        broker = StubBroker() if settings.broker == "stub" else RedisBroker(url=settings.valkey_url)  # type: ignore[no-untyped-call]
    dramatiq.set_broker(broker)
    return broker


broker = configure_broker(load_settings())
