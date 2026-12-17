"""Prometheus metrics for Grafana (deploy/monitoring). Served on their own port inside the Docker
network, never through the public API. Job outcomes are counted in Valkey by whichever worker
process finished the job, so they add up across processes and containers."""

import threading
import time
from collections.abc import Awaitable, Callable, Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from prometheus_client import CollectorRegistry, Counter, Histogram, generate_latest
from prometheus_client.core import CounterMetricFamily, GaugeMetricFamily
from prometheus_client.registry import Collector
from redis import Redis
from starlette.requests import Request
from starlette.responses import Response

from craftik.jobs.store import JOB_OUTCOMES_KEY, SEP

QUEUES = ("pdf", "images")
METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"}
"""Any other method is counted as "other": a label must not take arbitrary values."""

HTTP = CollectorRegistry()
REQUESTS = Counter(
    "craftik_http_requests", "API requests", ["method", "route", "status"], registry=HTTP
)
LATENCY = Histogram(
    "craftik_http_request_seconds",
    "API response time",
    ["route"],
    buckets=(0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10),
    registry=HTTP,
)


async def track_requests(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    """Count requests by route template (never the concrete path: it holds file ids)."""
    started = time.perf_counter()
    status = "500"  # an exception below becomes a 500 further out: count it as one
    try:
        response = await call_next(request)
        status = str(response.status_code)
        return response
    finally:
        route = getattr(request.scope.get("route"), "path", "unmatched")
        method = request.method if request.method in METHODS else "other"
        REQUESTS.labels(method, route, status).inc()
        LATENCY.labels(route).observe(time.perf_counter() - started)


class _Valkey(Collector):
    def __init__(self, redis: Redis) -> None:
        self.redis = redis

    def collect(self) -> Iterator[CounterMetricFamily | GaugeMetricFamily]:
        jobs = CounterMetricFamily(
            "craftik_jobs",
            "Finished jobs by kind and outcome",
            labels=["kind", "status", "error_code"],
        )
        for field, count in (self.redis.hgetall(JOB_OUTCOMES_KEY) or {}).items():
            raw = field.decode() if isinstance(field, bytes) else str(field)
            kind, status, code = [*raw.split(SEP), "", "", ""][:3]
            jobs.add_metric([kind, status, code], float(count))
        yield jobs
        queued = GaugeMetricFamily(
            "craftik_queue_messages", "Messages waiting or in progress", labels=["queue"]
        )
        for queue in QUEUES:
            queued.add_metric([queue], float(self.redis.hlen(f"dramatiq:{queue}.msgs")))
        yield queued
        workers = GaugeMetricFamily(
            "craftik_worker_alive", "A worker has checked in recently", labels=["queue"]
        )
        for queue in QUEUES:
            workers.add_metric([queue], float(bool(self.redis.exists(f"heartbeat:{queue}"))))
        yield workers


def render_metrics(redis: Redis) -> str:
    registry = CollectorRegistry()
    registry.register(_Valkey(redis))
    return (generate_latest(HTTP) + generate_latest(registry)).decode()


def serve_metrics(redis: Redis, port: int) -> ThreadingHTTPServer:
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            body = render_metrics(redis).encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; version=0.0.4")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *_: object) -> None:  # scrapes every 15 s: no access log
            pass

    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server
