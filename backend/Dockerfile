# syntax=docker/dockerfile:1
FROM python:3.15-slim AS build
COPY --from=ghcr.io/astral-sh/uv:0.12.18 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=0
WORKDIR /app
RUN --mount=type=cache,target=/root/.cache/uv \
    --mount=type=bind,source=uv.lock,target=uv.lock \
    --mount=type=bind,source=pyproject.toml,target=pyproject.toml \
    uv sync --locked --no-install-project --no-dev
COPY pyproject.toml uv.lock ./
COPY src ./src
RUN --mount=type=cache,target=/root/.cache/uv uv sync --locked --no-dev --no-editable
COPY tools/fetch_fonts.py ./tools/
RUN /app/.venv/bin/python tools/fetch_fonts.py /app/fonts

FROM python:3.15-slim
# gifsicle optimises GIFs from the GIF maker (without it they are just larger).
RUN apt-get update \
    && apt-get install -y --no-install-recommends gifsicle \
    && rm -rf /var/lib/apt/lists/*
RUN useradd --system --uid 10001 --no-create-home craftik \
    && mkdir -p /data/storage \
    && chown craftik:craftik /data/storage
COPY --from=build /app/.venv /app/.venv
COPY --from=build /app/fonts /app/fonts
ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    CRAFTIK_STORAGE_DIR=/data/storage \
    CRAFTIK_FONTS_DIR=/app/fonts
WORKDIR /app
USER craftik
EXPOSE 8000
CMD ["uvicorn", "craftik.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
