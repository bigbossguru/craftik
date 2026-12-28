"""Background job actors. Run the worker with `dramatiq craftik.jobs.actors`."""

import hashlib
import io
import json
import logging
import threading
import time
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, cast

import cv2
import dramatiq
import numpy as np
from PIL import Image
from pydantic import TypeAdapter
from redis import Redis

from craftik.imaging import gif as gif_
from craftik.imaging.a4 import A4Settings, build_pdf
from craftik.imaging.crop import Box, ResultTooLarge, crop_picture, write_zip
from craftik.imaging.pictures import open_picture
from craftik.imaging.scan import (
    DETECT_SIZE,
    MAX_SIDE,
    DocumentType,
    Mode,
    detect_corners,
    enhance,
    lay_flat,
    load_image,
    warp,
)
from craftik.jobs import broker as _broker  # noqa: F401  (configures the broker first)
from craftik.jobs.store import JobStatus, JobStore
from craftik.pdf import PdfOperationError, result_name
from craftik.pdf.analyze import analyze
from craftik.pdf.cache import save_structure
from craftik.pdf.editor import AddImage, AnyOp, Op, apply_ops
from craftik.pdf.pages import edit_pages
from craftik.pdf.protect import protect, unlock
from craftik.settings import load_settings
from craftik.storage.files import CHUNK_SIZE, FileMeta, FileNotFound, FileStore, FileTooLarge
from craftik.storage.sniff import RESULT_MEDIA_TYPES

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class JobContext:
    files: FileStore
    jobs: JobStore


_context: JobContext | None = None


def set_context(context: JobContext | None) -> None:
    """Override the stores used by actors (tests); None restores the default."""
    global _context
    _context = context


def context() -> JobContext:
    global _context
    if _context is None:
        settings = load_settings()
        redis = Redis.from_url(settings.valkey_url)
        ttl = timedelta(seconds=settings.file_ttl_seconds)
        _context = JobContext(FileStore(settings.storage_dir, redis, ttl), JobStore(redis, ttl))
    return _context


QUICK = "pdf"
"""PDF work a person waits for at the screen (pages, passwords, analysis, edits): seconds."""
HEAVY = "images"
"""Photos, GIFs and crops: heavy, so they get their own workers and never hold up QUICK."""

# OpenCV would use every core for each job; jobs already run side by side.
cv2.setNumThreads(2)


@dramatiq.actor(max_retries=0, queue_name=QUICK)
def checksum_file(job_id: str, file_id: str, owner_id: str) -> None:
    """Diagnostic job proving the queue end to end: SHA-256 of an uploaded file."""
    ctx = context()
    ctx.jobs.update(job_id, status=JobStatus.running, progress=0.0)
    try:
        meta = ctx.files.get(file_id, owner_id)
        digest = hashlib.sha256()
        done = 0
        with ctx.files.path(meta).open("rb") as source:
            while chunk := source.read(CHUNK_SIZE):
                digest.update(chunk)
                done += len(chunk)
                ctx.jobs.update(job_id, progress=done / max(meta.size, 1))
    except FileNotFound:
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="file_not_found")
        return
    except Exception:
        log.exception("checksum job %s failed", job_id)
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="internal_error")
        return
    ctx.jobs.update(
        job_id, status=JobStatus.done, progress=1.0, result={"sha256": digest.hexdigest()}
    )


MAX_RESULT_BYTES = 4 * load_settings().max_upload_bytes
"""A result may be a little larger than its input (e.g. after decryption)."""

SUFFIXES = {"pages": "_edited", "edit": "_edited", "protect": "_protected", "unlock": "_unlocked"}
EDIT_IMAGE_TYPES = {"image/png", "image/jpeg", "image/webp"}
_OPS = TypeAdapter(list[Op])


def _owned_images(ctx: JobContext, owner_id: str, ops: list[AnyOp]) -> dict[str, bytes]:
    """Images for add_image: only the owner's own image files; others stay missing."""
    images: dict[str, bytes] = {}
    for op in ops:
        if isinstance(op, AddImage) and op.file_id not in images:
            try:
                meta = ctx.files.get(op.file_id, owner_id)
            except FileNotFound:
                continue
            if meta.media_type in EDIT_IMAGE_TYPES:
                images[op.file_id] = ctx.files.path(meta).read_bytes()
    return images


def _run(kind: str, data: bytes, params: dict[str, Any]) -> bytes:
    if kind == "pages":
        return edit_pages(
            data, [(int(p["index"]), int(p.get("rotate", 0))) for p in params["pages"]]
        )
    if kind == "protect":
        return protect(
            data,
            str(params["password"]),
            allow_print=bool(params["allow_print"]),
            allow_copy=bool(params["allow_copy"]),
        )
    if kind == "unlock":
        return unlock(data, str(params["password"]))
    raise PdfOperationError("bad_request")


PDF_TIME_LIMIT_MS = 120_000


@dramatiq.actor(max_retries=0, time_limit=PDF_TIME_LIMIT_MS, queue_name=QUICK)
def pdf_operation(job_id: str, file_id: str, owner_id: str, kind: str) -> None:
    """Page editing and passwords. Parameters (possibly a password) come from the job store,
    never from the queue message, and nothing escapes this function: a failure is recorded
    on the job instead of reaching Dramatiq's logs and dead-letter queue."""
    try:
        _pdf_operation(job_id, file_id, owner_id, kind)
    except BaseException as error:
        log.error("pdf job %s (%s) aborted: %s", job_id, kind, type(error).__name__)
        try:
            context().jobs.update(job_id, status=JobStatus.failed, error_code="internal_error")
        except Exception:
            log.error("pdf job %s: could not record the failure", job_id)
        if isinstance(error, KeyboardInterrupt | SystemExit):
            raise


def _pdf_operation(job_id: str, file_id: str, owner_id: str, kind: str) -> None:
    ctx = context()
    params = ctx.jobs.take_params(job_id)
    if params is None:
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="internal_error")
        return
    ctx.jobs.update(job_id, status=JobStatus.running, progress=0.1)
    try:
        meta = ctx.files.get(file_id, owner_id)
        data = ctx.files.path(meta).read_bytes()
        if kind == "analyze":
            structure = analyze(data).model_dump_json()
            save_structure(ctx.jobs.redis, file_id, structure, ctx.files.ttl)
            ctx.jobs.update(
                job_id, status=JobStatus.done, progress=1.0, result={"structure": "ready"}
            )
            return
        report: dict[str, str] | None = None
        if kind == "edit":
            ops = _OPS.validate_python(params["ops"])
            out, results = apply_ops(data, ops, _owned_images(ctx, owner_id, ops))
            failed = [{"index": i, "error": r.error} for i, r in enumerate(results) if not r.ok]
            report = {
                "applied": str(len(results) - len(failed)),
                "font_substituted": str(sum(r.ok and r.font_substituted for r in results)),
                "fonts_normalized": "1" if results.fonts_normalized else "0",
                "too_long": str(sum(r.ok and r.warning == "too_long" for r in results)),
                "failed": json.dumps(failed),
            }
            if len(failed) == len(results):
                ctx.jobs.update(
                    job_id, status=JobStatus.failed, error_code="nothing_applied", result=report
                )
                return
        else:
            out = _run(kind, data, params)
        ctx.jobs.update(job_id, progress=0.9)
        result = ctx.files.save(
            owner_id, result_name(meta.name, SUFFIXES[kind]), io.BytesIO(out), MAX_RESULT_BYTES
        )
    except PdfOperationError as error:
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code=error.code)
        return
    except FileNotFound:
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="file_not_found")
        return
    ctx.jobs.update(
        job_id, status=JobStatus.done, progress=1.0, result_file_id=result.id, result=report
    )


SCAN_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/heic"}
PREVIEW_SIZE = 1400
"""Long side of a preview, in pixels."""
PREVIEW_SOURCE = 2000
"""Long side of the photo a preview is made from: the sheet usually fills most of it."""
_ROTATIONS = {
    90: cv2.ROTATE_90_CLOCKWISE,
    180: cv2.ROTATE_180,
    270: cv2.ROTATE_90_COUNTERCLOCKWISE,
}


def _scan_page(
    ctx: JobContext,
    owner_id: str,
    page: dict[str, Any],
    mode: Mode,
    strength: float,
    document_type: DocumentType,
    max_side: int = MAX_SIDE,
) -> np.ndarray:
    meta = ctx.files.get(str(page["file_id"]), owner_id)
    if meta.media_type not in SCAN_IMAGE_TYPES:
        raise PdfOperationError("unsupported_type")
    image = load_image(ctx.files.path(meta).read_bytes(), max_side)
    corners = page.get("corners")
    if corners:
        image = warp(image, [(float(x), float(y)) for x, y in corners], document_type)
    rotate = int(page.get("rotate", 0)) % 360
    if rotate:
        image = cv2.rotate(image, _ROTATIONS[rotate])
    if document_type != "document":
        image = lay_flat(image)
    return enhance(image, mode, strength, document_type)


@dramatiq.actor(max_retries=0, time_limit=PDF_TIME_LIMIT_MS * 3, queue_name=HEAVY)
def scan_operation(job_id: str, owner_id: str, kind: str) -> None:
    """Photos of documents: find the sheet, preview the result, build the A4 PDF."""
    try:
        _scan_operation(job_id, owner_id, kind)
    except BaseException as error:
        log.error("scan job %s (%s) aborted: %s", job_id, kind, type(error).__name__)
        try:
            context().jobs.update(job_id, status=JobStatus.failed, error_code="internal_error")
        except Exception:
            log.error("scan job %s: could not record the failure", job_id)
        if isinstance(error, KeyboardInterrupt | SystemExit):
            raise


def _scan_operation(job_id: str, owner_id: str, kind: str) -> None:
    ctx = context()
    params = ctx.jobs.take_params(job_id)
    if params is None:
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="internal_error")
        return
    ctx.jobs.update(job_id, status=JobStatus.running, progress=0.05)
    mode: Mode = params.get("mode", "color")
    strength = float(params.get("strength", 0.6))
    document_type: DocumentType = params.get("document_type", "document")
    try:
        if kind == "scan_detect":
            meta = ctx.files.get(str(params["file_id"]), owner_id)
            photo = load_image(ctx.files.path(meta).read_bytes(), DETECT_SIZE)
            corners = detect_corners(photo, document_type)
            ctx.jobs.update(
                job_id, status=JobStatus.done, progress=1.0, result={"corners": json.dumps(corners)}
            )
            return
        if kind == "scan_preview":
            # The preview is made from a small copy: same look, a fraction of the work.
            image = _scan_page(ctx, owner_id, params, mode, strength, document_type, PREVIEW_SOURCE)
            h, w = image.shape[:2]
            scale = min(1.0, PREVIEW_SIZE / max(h, w))
            small = cv2.resize(
                image, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA
            )
            ok, data = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 80])
            if not ok:
                raise PdfOperationError("bad_request")
            result = ctx.files.save(
                owner_id, "preview.jpg", io.BytesIO(bytes(data)), MAX_RESULT_BYTES
            )
        else:
            pages = params["pages"]

            def processed() -> Iterator[np.ndarray]:
                # One page in memory at a time: each goes into the PDF before the next is read.
                for number, page in enumerate(pages):
                    yield _scan_page(ctx, owner_id, page, mode, strength, document_type)
                    ctx.jobs.update(job_id, progress=0.05 + 0.85 * (number + 1) / len(pages))

            a4 = A4Settings.model_validate(params.get("a4") or {})
            pdf = build_pdf(processed(), a4, document_type)
            result = ctx.files.save(owner_id, "Документ.pdf", io.BytesIO(pdf), MAX_RESULT_BYTES)
    except PdfOperationError as error:
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code=error.code)
        return
    except FileNotFound:
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="file_not_found")
        return
    except OSError:  # an image the decoder cannot read
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="bad_image")
        return
    ctx.jobs.update(job_id, status=JobStatus.done, progress=1.0, result_file_id=result.id)


IMAGE_TYPES = SCAN_IMAGE_TYPES | {"image/gif"}
"""Pictures the GIF maker and batch crop take."""
IMAGE_TIME_LIMIT_MS = 300_000
GIF_SOURCE_SIDE = 2 * gif_.MAX_SIDE
"""Frames are read at most this large: enough for any GIF canvas, a fraction of a photo."""


def _picture(
    ctx: JobContext, owner_id: str, file_id: str, max_side: int | None = None
) -> tuple[FileMeta, Image.Image]:
    meta = ctx.files.get(file_id, owner_id)
    if meta.media_type not in IMAGE_TYPES:
        raise PdfOperationError("unsupported_type")
    return meta, open_picture(ctx.files.path(meta).read_bytes(), max_side)


@dramatiq.actor(max_retries=0, time_limit=IMAGE_TIME_LIMIT_MS, queue_name=HEAVY)
def image_operation(job_id: str, owner_id: str, kind: str) -> None:
    """Pictures in, one file out: an animated GIF, or a ZIP of cropped pictures."""
    try:
        _image_operation(job_id, owner_id, kind)
    except BaseException as error:
        log.error("image job %s (%s) aborted: %s", job_id, kind, type(error).__name__)
        try:
            context().jobs.update(job_id, status=JobStatus.failed, error_code="internal_error")
        except Exception:
            log.error("image job %s: could not record the failure", job_id)
        if isinstance(error, KeyboardInterrupt | SystemExit):
            raise


def _image_operation(job_id: str, owner_id: str, kind: str) -> None:
    ctx = context()
    params = ctx.jobs.take_params(job_id)
    if params is None:
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="internal_error")
        return
    ctx.jobs.update(job_id, status=JobStatus.running, progress=0.05)
    try:
        if kind == "gif":
            frames = params["frames"]

            def gif_frames() -> Iterator[gif_.Frame]:
                for number, frame in enumerate(frames):
                    _, picture = _picture(ctx, owner_id, frame["file_id"], GIF_SOURCE_SIDE)
                    yield picture, frame.get("delay_ms")
                    del picture
                    ctx.jobs.update(job_id, progress=0.05 + 0.8 * (number + 1) / len(frames))

            settings = gif_.GifSettings.model_validate(params.get("settings") or {})
            data = gif_.build_gif(gif_frames(), settings, count=len(frames))
            result = ctx.files.save(owner_id, "Анимация.gif", io.BytesIO(data), MAX_RESULT_BYTES)
        else:
            images = params["images"]
            ratio = params.get("ratio")
            size = cast(tuple[int, int], tuple(params["size"])) if params.get("size") else None

            def cropped() -> Iterator[tuple[str, str, Image.Image]]:
                for number, item in enumerate(images):
                    meta, picture = _picture(ctx, owner_id, item["file_id"])
                    box = cast(Box, tuple(item["box"])) if item.get("box") else None
                    out = crop_picture(picture, box, ratio, size)
                    del picture  # the next picture is not opened while this one is held
                    yield meta.name, meta.media_type, out
                    del out
                    ctx.jobs.update(job_id, progress=0.05 + 0.85 * (number + 1) / len(images))

            # Built on the storage volume: /tmp in the worker is memory (tmpfs).
            target = ctx.files.scratch()
            try:
                write_zip(cropped(), params.get("format", "same"), target, MAX_RESULT_BYTES)
                with target.open("rb") as archive:
                    result = ctx.files.save(
                        owner_id, "Кадрирование.zip", archive, MAX_RESULT_BYTES, RESULT_MEDIA_TYPES
                    )
            finally:
                target.unlink(missing_ok=True)
    except PdfOperationError as error:
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code=error.code)
        return
    except FileNotFound:
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="file_not_found")
        return
    except (ResultTooLarge, FileTooLarge):
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="result_too_large")
        return
    except OSError:  # a picture the decoder cannot read, or too large
        ctx.jobs.update(job_id, status=JobStatus.failed, error_code="bad_image")
        return
    ctx.jobs.update(job_id, status=JobStatus.done, progress=1.0, result_file_id=result.id)


HEARTBEAT_S = 30


class Heartbeat(dramatiq.Middleware):
    """A worker checks in every 30 s for each queue it serves (key lives 2 minutes): the
    readiness check and the monitor see a dead or missing worker within two minutes."""

    def __init__(self) -> None:
        self.stop = threading.Event()

    def after_worker_boot(self, broker: dramatiq.Broker, worker: dramatiq.Worker) -> None:
        served = worker.consumer_whitelist or broker.get_declared_queues()
        queues = [q for q in served if "." not in q]
        self.stop.clear()
        self._beat(queues)
        threading.Thread(target=self._loop, args=(queues,), daemon=True).start()

    def before_worker_shutdown(self, broker: dramatiq.Broker, worker: dramatiq.Worker) -> None:
        self.stop.set()

    def _loop(self, queues: list[str]) -> None:
        while not self.stop.wait(HEARTBEAT_S):
            self._beat(queues)

    @staticmethod
    def _beat(queues: list[str]) -> None:
        try:
            redis = context().jobs.redis
            for queue in queues:
                redis.set(f"heartbeat:{queue}", str(int(time.time())), ex=4 * HEARTBEAT_S)
        except Exception as error:  # Valkey away for a moment: the next beat tries again
            log.warning("heartbeat failed: %s", type(error).__name__)


dramatiq.get_broker().add_middleware(Heartbeat())
