from typing import Any

import pytest

from app.api.limits import WINDOW_SECONDS, RateLimiter, client_key


class Clock:
    def __init__(self) -> None:
        self.now = 1_000.0

    def __call__(self) -> float:
        return self.now


def scope(forwarded: str | None = None, client: tuple[str, int] | None = ("10.0.0.1", 1)) -> Any:
    headers = [] if forwarded is None else [(b"x-forwarded-for", forwarded.encode())]
    return {"type": "http", "headers": headers, "client": client}


def test_allows_up_to_the_limit_then_blocks() -> None:
    limiter = RateLimiter(3, Clock())
    assert [limiter.check("a") for _ in range(3)] == [None, None, None]
    assert limiter.check("a") == 60


def test_keys_are_independent() -> None:
    limiter = RateLimiter(1, Clock())
    assert limiter.check("a") is None
    assert limiter.check("b") is None
    assert limiter.check("a") is not None


def test_window_slides() -> None:
    clock = Clock()
    limiter = RateLimiter(2, clock)
    limiter.check("a")
    clock.now += 30
    limiter.check("a")
    assert limiter.check("a") == 30  # the first hit expires in 30 s
    clock.now += 30
    assert limiter.check("a") is None


def test_retry_after_is_at_least_one_second() -> None:
    clock = Clock()
    limiter = RateLimiter(1, clock)
    limiter.check("a")
    clock.now += WINDOW_SECONDS - 0.1
    assert limiter.check("a") == 1


def test_forgets_old_keys_when_full() -> None:
    clock = Clock()
    limiter = RateLimiter(1, clock, max_keys=3)
    for key in ("a", "b", "c"):
        limiter.check(key)
    clock.now += WINDOW_SECONDS
    limiter.check("d")  # triggers cleanup of the expired keys
    assert limiter.check("a") is None  # "a" was forgotten, so it starts fresh


def test_never_grows_past_max_keys_under_a_flood() -> None:
    limiter = RateLimiter(1, Clock(), max_keys=5)
    for index in range(50):
        limiter.check(f"client-{index}")
    assert len(limiter._hits) <= 5  # noqa: SLF001 - checking the memory bound


def test_key_is_the_last_forwarded_address() -> None:
    assert client_key(scope("203.0.113.9")) == "203.0.113.9"
    assert client_key(scope("198.51.100.1, 203.0.113.9")) == "203.0.113.9"


def test_spoofed_leading_addresses_are_ignored() -> None:
    assert client_key(scope("1.1.1.1, 2.2.2.2, 203.0.113.9")) == "203.0.113.9"


def test_normalises_ipv6() -> None:
    assert client_key(scope("2001:DB8:0:0:0:0:0:1")) == "2001:db8::1"


@pytest.mark.parametrize("forwarded", ["not-an-ip", "", "1.1.1.1, ", "1.1.1.1, evil"])
def test_falls_back_to_the_connection_address(forwarded: str) -> None:
    assert client_key(scope(forwarded)) == "10.0.0.1"


def test_unknown_without_any_address() -> None:
    assert client_key(scope(client=None)) == "unknown"
