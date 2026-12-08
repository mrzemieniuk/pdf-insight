"""ASGI middleware: request context and logging, rate limit, body size limit.

Written as plain ASGI (not ``BaseHTTPMiddleware``) so that request bodies can be limited while
they stream. Only metadata is logged: never the request body, document text or model output.
"""

import logging
import time
import traceback
import uuid
from collections.abc import Collection

from starlette.datastructures import Headers, MutableHeaders
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api.errors import ErrorCode, error_response
from app.api.limits import RateLimiter, client_key

logger = logging.getLogger("pdf_insight.access")

MAX_LOGGED_PATH = 100

# Set on every response. The API only returns JSON about one document, so nothing may be cached
# (by the browser or an intermediary) and nothing may be re-interpreted as another content type.
SECURITY_HEADERS = {"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"}


class RequestContextMiddleware:
    """Gives every request an id and security headers, logs metadata, turns errors into a 500.

    Sits inside the CORS middleware, so even a 500 carries CORS headers.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request_id = uuid.uuid4().hex
        scope.setdefault("state", {})["request_id"] = request_id
        started = time.perf_counter()
        status = 500
        response_started = False

        async def send_with_id(message: Message) -> None:
            nonlocal status, response_started
            if message["type"] == "http.response.start":
                status = message["status"]
                response_started = True
                headers = MutableHeaders(scope=message)
                headers["X-Request-ID"] = request_id
                for name, value in SECURITY_HEADERS.items():
                    headers[name] = value
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        except Exception as exc:
            # Log where it happened, never the message: it may quote document text.
            frame = traceback.extract_tb(exc.__traceback__)[-1]
            logger.error(
                "request_id=%s unhandled=%s at=%s:%s",
                request_id,
                type(exc).__name__,
                frame.filename.rsplit("/", 1)[-1],
                frame.lineno,
            )
            if response_started:
                raise
            status = 500
            response = error_response(500, ErrorCode.INTERNAL_ERROR, "Internal server error.")
            await response(scope, receive, send_with_id)
        finally:
            duration_ms = round((time.perf_counter() - started) * 1000)
            content_length = Headers(scope=scope).get("content-length", "-")
            logger.info(
                "request_id=%s method=%s path=%a status=%s duration_ms=%s content_length=%a",
                request_id,
                scope["method"],
                scope["path"][:MAX_LOGGED_PATH],
                status,
                duration_ms,
                content_length,
            )


class RateLimitMiddleware:
    """Limits requests per client for the given paths and methods, before the body is read."""

    def __init__(
        self,
        app: ASGIApp,
        limiter: RateLimiter,
        paths: Collection[str],
        methods: Collection[str] = ("POST",),
    ) -> None:
        self.app = app
        self.limiter = limiter
        self.paths = frozenset(paths)
        self.methods = frozenset(methods)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (
            scope["type"] == "http"
            and scope["path"] in self.paths
            and scope["method"] in self.methods
        ):
            retry_after = self.limiter.check(client_key(scope))
            if retry_after is not None:
                response = error_response(
                    429,
                    ErrorCode.RATE_LIMITED,
                    "Too many requests. Try again later.",
                    headers={"Retry-After": str(retry_after)},
                )
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


class BodySizeLimitMiddleware:
    """Rejects bodies over the limit, by ``Content-Length`` and while streaming without one."""

    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        declared = Headers(scope=scope).get("content-length")
        if declared is not None:
            try:
                too_large = int(declared) > self.max_bytes
            except ValueError:
                response = error_response(400, ErrorCode.INVALID_REQUEST, "Invalid Content-Length.")
                await response(scope, receive, send)
                return
            if too_large:
                await self._reject(scope, receive, send)
                return

        received = 0

        async def limited_receive() -> Message:
            nonlocal received
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self.max_bytes:
                    # FastAPI turns any other exception raised while it reads the body into
                    # a 400, but re-raises an HTTPException, which the app maps to a 413.
                    raise StarletteHTTPException(status_code=413)
            return message

        await self.app(scope, limited_receive, send)

    async def _reject(self, scope: Scope, receive: Receive, send: Send) -> None:
        response = error_response(
            413, ErrorCode.PAYLOAD_TOO_LARGE, "The request body is too large."
        )
        await response(scope, receive, send)
