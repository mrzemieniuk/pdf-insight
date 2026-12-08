"""Per-client rate limiting, kept in the memory of one instance.

With several Cloud Run instances the limit is approximate; ``max-instances`` is the hard cost cap.
"""

import ipaddress
import math
import time
from collections import deque
from collections.abc import Callable

from starlette.datastructures import Headers
from starlette.types import Scope

WINDOW_SECONDS = 60.0


class RateLimiter:
    """Sliding window: at most ``limit`` requests per key within the last minute."""

    def __init__(
        self,
        limit: int,
        clock: Callable[[], float] = time.monotonic,
        max_keys: int = 10_000,
    ) -> None:
        self._limit = limit
        self._clock = clock
        self._max_keys = max_keys
        self._hits: dict[str, deque[float]] = {}

    def check(self, key: str) -> int | None:
        """Record a request. Return ``None`` if allowed, else seconds until a retry can work."""
        now = self._clock()
        window = self._hits.get(key)
        if window is None:
            self._make_room()
            window = self._hits[key] = deque()
        while window and now - window[0] >= WINDOW_SECONDS:
            window.popleft()
        if len(window) >= self._limit:
            return max(1, math.ceil(WINDOW_SECONDS - (now - window[0])))
        window.append(now)
        return None

    def _make_room(self) -> None:
        if len(self._hits) < self._max_keys:
            return
        now = self._clock()
        expired = [
            key for key, hits in self._hits.items() if not hits or now - hits[-1] >= WINDOW_SECONDS
        ]
        for key in expired:
            del self._hits[key]
        # Still full (a flood of distinct clients): forget the oldest keys.
        while len(self._hits) >= self._max_keys:
            del self._hits[next(iter(self._hits))]


def client_key(scope: Scope) -> str:
    """The rate limit key of a request.

    Behind Google's front end the last ``X-Forwarded-For`` entry is the one the infrastructure
    appended; earlier entries come from the client and are ignored, so they cannot be spoofed.
    Without a valid header the connection address is used.
    """
    forwarded = Headers(scope=scope).get("x-forwarded-for")
    if forwarded:
        candidate = forwarded.split(",")[-1].strip()
        try:
            return str(ipaddress.ip_address(candidate))
        except ValueError:
            pass
    client = scope.get("client")
    if client:
        return str(client[0])
    return "unknown"
