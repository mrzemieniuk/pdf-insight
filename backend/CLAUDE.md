# Backend

Python 3.14, FastAPI, Pydantic v2, `google-genai` SDK in Vertex AI mode. Runs on Cloud Run (`europe-central2`). The GCP project ID comes from env (`GOOGLE_CLOUD_PROJECT`) and is stored as a GitHub Actions secret; never hardcode it in the repo. Dependencies and lockfile managed with `uv`.

## Structure

- `app/main.py` — entrypoint only: `app = create_app(Settings())`. Importing it needs the full environment.
- `app/factory.py` — `create_app(settings, analyzer)`: wiring of CORS, middleware, error handlers and routes. Tests import this, not `main`.
- `app/analyzer.py` — the `Analyzer` protocol, the only thing the HTTP layer knows about the model.
- `app/api/` — HTTP layer: `routes.py` (`POST /api/analyze`, `GET /health`), `models.py` (request), `errors.py` (codes, error shape), `limits.py` (rate limiter, client key), `middleware.py` (request id and logging, rate limit, body size limit).
- `app/schema.py` — Pydantic models of the result. Mirror of `frontend/src/lib/schema.ts`.
- `app/llm/` — Gemini client wrapper, retry, chunking (map → reduce).
- `app/prompts/` — prompt text as versioned files (`analyze_v1.md`, …). Code loads them; no prompt strings inline.
- `app/postprocess/` — deterministic checks after the model: amounts and dates must appear in the source text, ISO codes, sentence and item counts. Adds `warnings`, never silently rewrites values.
- `app/config.py` — settings from environment (pydantic-settings). Fail fast on missing config.
- `tests/` — pytest. The model client is always mocked in unit tests; live calls only in `tests/evals/`, run manually.

## Rules

- Auth to Vertex AI via ADC only (service account on Cloud Run, `gcloud auth application-default login` locally). No API keys in code, env or tests.
- Config via env: `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, `GEMINI_MODEL`, `ALLOWED_ORIGINS`, limits. See `.env.example`. Every value is required (no production defaults in code); missing config stops the app at startup.
- Create the Gen AI client explicitly with `enterprise=True`, project and location, never from an env switch, so a missing setting can never fall back to the Developer API and an API key. (`vertexai` is the legacy name of the same flag.)
- `/docs`, `/redoc` and `/openapi.json` are disabled: the demo API is public and not meant to be browsed.
- Structured output: request JSON with a response schema, then validate with Pydantic anyway. Invalid → exactly one retry (with the validation error fed back), then `502` with code `AI_INVALID_RESPONSE`.
- Time budget: the whole request must fit in 30 s end to end. Model call timeout up to 27 s (ADR 0010); skip the retry if the budget is spent and return the error.
- Prompt injection: document text goes in the user turn between unique delimiters; the system instruction says it is data. If the model reports embedded instructions, surface them in `warnings`.
- Generation settings (temperature, thinking) follow the official docs for the chosen model. Check before changing.
- Limits: request body size, total text length, pages count, rate limit per client IP (`X-Forwarded-For` on Cloud Run). Return `413` / `429` with error codes. The in-memory limiter is per instance, so it is approximate; `max-instances` is the hard cost cap.
- Map FastAPI request validation errors (422 by default) to `400 INVALID_REQUEST`, as in the API contract.
- CORS: only origins from `ALLOWED_ORIGINS` (prod: `https://mrzemieniuk.github.io`). No wildcard.
- Errors return `{"error": {"code": "...", "message": "..."}}`. Codes are stable; the frontend maps them to Polish messages.
- Log metadata only: request id, sizes, timings, model, attempt count, error code. Never document text or model output.
- ruff (lint + format), mypy `strict`, pytest must pass.
