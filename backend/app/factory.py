"""Application factory: wires settings, middleware, error handlers and routes."""

import logging
import sys

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.cors import CORSMiddleware
from starlette.responses import JSONResponse

from app.analyzer import Analyzer
from app.api.errors import AppError, ErrorCode, error_response
from app.api.limits import RateLimiter
from app.api.middleware import (
    BodySizeLimitMiddleware,
    RateLimitMiddleware,
    RequestContextMiddleware,
)
from app.api.routes import create_router
from app.config import Settings


def configure_logging() -> None:
    logger = logging.getLogger("pdf_insight")
    if not logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
        logger.addHandler(handler)
    logger.setLevel(logging.INFO)


def create_app(settings: Settings, analyzer: Analyzer | None = None) -> FastAPI:
    configure_logging()

    # The API is public and not meant to be browsed: no /docs, /redoc or /openapi.json.
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)

    @app.exception_handler(AppError)
    async def handle_app_error(_: Request, exc: AppError) -> JSONResponse:
        return error_response(exc.status_code, exc.code, exc.message, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_: Request, __: RequestValidationError) -> JSONResponse:
        # Never echo the validation details: they quote the request input (document text).
        return error_response(
            400, ErrorCode.INVALID_REQUEST, "The request does not match the expected format."
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        headers = dict(exc.headers) if exc.headers else None
        if exc.status_code == 413:
            return error_response(
                413, ErrorCode.PAYLOAD_TOO_LARGE, "The request body is too large."
            )
        if exc.status_code == 404:
            return error_response(404, ErrorCode.NOT_FOUND, "Not found.", headers)
        if exc.status_code == 405:
            return error_response(405, ErrorCode.METHOD_NOT_ALLOWED, "Method not allowed.", headers)
        return error_response(
            exc.status_code, ErrorCode.INVALID_REQUEST, "The request cannot be processed.", headers
        )

    app.include_router(create_router(settings, analyzer))

    # The last middleware added is the outermost. CORS must wrap everything so that error
    # responses (413, 429, 500) also carry CORS headers and the browser can show them.
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_body_bytes)
    app.add_middleware(
        RateLimitMiddleware,
        limiter=RateLimiter(settings.rate_limit_per_minute),
        paths={"/api/analyze"},
    )
    app.add_middleware(RequestContextMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
        allow_credentials=False,
        expose_headers=["Retry-After", "X-Request-ID"],
    )
    return app
