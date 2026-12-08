# syntax=docker/dockerfile:1

# Stage 1: install the locked dependencies with uv into a virtual environment.
FROM python:3.14-slim AS builder
COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /uvx /bin/
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --locked --no-dev --no-install-project
COPY app ./app

# Stage 2: a slim runtime image without uv or build tools, running as a non-root user.
FROM python:3.14-slim
# Apply the Debian security fixes that the base image has not picked up yet (the scan blocks the
# deploy on fixable HIGH and CRITICAL findings). Remove pip too: nothing installs packages in the
# running image, and pip ships its own vendored libraries that scanners report.
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* \
    && python -m pip uninstall -y pip \
    && useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin app
WORKDIR /app
COPY --from=builder /app/.venv /app/.venv
COPY --from=builder /app/app /app/app
ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1
USER app
# Cloud Run sets PORT (8080). Configuration and credentials come from the environment (ADC).
EXPOSE 8080
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}"]
