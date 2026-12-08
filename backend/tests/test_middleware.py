import logging
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api.models import AnalyzeRequest
from app.factory import create_app
from app.schema import AnalysisResult

from .conftest import FakeAnalyzer, valid_request
from .support import ORIGIN, make_settings

URL = "/api/analyze"
MARKER = "TAJNY-FRAGMENT-UMOWY-7731"


def chunks(size: int, count: int) -> Iterator[bytes]:
    for _ in range(count):
        yield b"x" * size


# --- body size ---------------------------------------------------------------------------------


def test_declared_oversized_body_is_a_413() -> None:
    client = TestClient(create_app(make_settings(max_body_bytes=500), FakeAnalyzer()))
    response = client.post(URL, content=b"x" * 501, headers={"Content-Type": "application/json"})
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_streamed_oversized_body_without_content_length_is_a_413() -> None:
    client = TestClient(create_app(make_settings(max_body_bytes=500), FakeAnalyzer()))
    request = client.build_request(
        "POST", URL, content=chunks(100, 10), headers={"Content-Type": "application/json"}
    )
    assert "content-length" not in request.headers  # really streamed
    response = client.send(request)
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "PAYLOAD_TOO_LARGE"


def test_body_at_the_limit_is_accepted() -> None:
    body = b'{"fileName":"a.pdf","pages":[{"number":1,"text":"x"}]}'
    client = TestClient(create_app(make_settings(max_body_bytes=len(body)), FakeAnalyzer()))
    response = client.post(URL, content=body, headers={"Content-Type": "application/json"})
    assert response.status_code == 200


def test_invalid_content_length_is_a_400() -> None:
    client = TestClient(create_app(make_settings(), FakeAnalyzer()))
    response = client.post(
        URL, content=b"{}", headers={"Content-Type": "application/json", "Content-Length": "abc"}
    )
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_REQUEST"


# --- rate limit --------------------------------------------------------------------------------


def test_rate_limit_returns_429_with_retry_after() -> None:
    client = TestClient(create_app(make_settings(rate_limit_per_minute=2), FakeAnalyzer()))
    assert client.post(URL, json=valid_request()).status_code == 200
    assert client.post(URL, json=valid_request()).status_code == 200
    response = client.post(URL, json=valid_request())
    assert response.status_code == 429
    assert response.json()["error"]["code"] == "RATE_LIMITED"
    assert 1 <= int(response.headers["retry-after"]) <= 60


def test_rate_limit_is_per_client_address() -> None:
    client = TestClient(create_app(make_settings(rate_limit_per_minute=1), FakeAnalyzer()))
    first = {"X-Forwarded-For": "203.0.113.1"}
    second = {"X-Forwarded-For": "203.0.113.2"}
    assert client.post(URL, json=valid_request(), headers=first).status_code == 200
    assert client.post(URL, json=valid_request(), headers=first).status_code == 429
    assert client.post(URL, json=valid_request(), headers=second).status_code == 200


def test_spoofed_forwarded_prefix_does_not_dodge_the_limit() -> None:
    client = TestClient(create_app(make_settings(rate_limit_per_minute=1), FakeAnalyzer()))
    real = "203.0.113.9"
    assert (
        client.post(
            URL, json=valid_request(), headers={"X-Forwarded-For": f"1.1.1.1, {real}"}
        ).status_code
        == 200
    )
    assert (
        client.post(
            URL, json=valid_request(), headers={"X-Forwarded-For": f"2.2.2.2, {real}"}
        ).status_code
        == 429
    )


def test_rate_limit_only_applies_to_analyze() -> None:
    client = TestClient(create_app(make_settings(rate_limit_per_minute=1), FakeAnalyzer()))
    assert client.post(URL, json=valid_request()).status_code == 200
    for _ in range(5):
        assert client.get("/health").status_code == 200


def test_rejected_requests_count_against_the_limit() -> None:
    client = TestClient(create_app(make_settings(rate_limit_per_minute=2), FakeAnalyzer()))
    assert client.post(URL, json={}).status_code == 400
    assert client.post(URL, json={}).status_code == 400
    assert client.post(URL, json=valid_request()).status_code == 429


# --- CORS --------------------------------------------------------------------------------------


def test_allowed_origin_gets_cors_headers(client: TestClient) -> None:
    response = client.post(URL, json=valid_request(), headers={"Origin": ORIGIN})
    assert response.headers["access-control-allow-origin"] == ORIGIN
    assert "access-control-allow-credentials" not in response.headers


def test_other_origin_gets_no_cors_headers(client: TestClient) -> None:
    response = client.post(URL, json=valid_request(), headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in response.headers


def test_no_wildcard_origin(client: TestClient) -> None:
    response = client.get("/health", headers={"Origin": "https://evil.example"})
    assert response.headers.get("access-control-allow-origin") != "*"


def test_preflight_for_the_allowed_origin(client: TestClient) -> None:
    response = client.options(
        URL,
        headers={
            "Origin": ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == ORIGIN
    assert "POST" in response.headers["access-control-allow-methods"]


def test_preflight_for_another_origin_is_refused(client: TestClient) -> None:
    response = client.options(
        URL,
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_error_responses_carry_cors_headers() -> None:
    client = TestClient(
        create_app(make_settings(rate_limit_per_minute=2, max_body_bytes=500), FakeAnalyzer())
    )
    headers = {"Origin": ORIGIN, "Content-Type": "application/json"}
    too_large = client.post(URL, content=b"x" * 501, headers=headers)
    assert too_large.status_code == 413
    assert too_large.headers["access-control-allow-origin"] == ORIGIN
    assert client.post(URL, json=valid_request(), headers={"Origin": ORIGIN}).status_code == 200
    limited = client.post(URL, json=valid_request(), headers={"Origin": ORIGIN})
    assert limited.status_code == 429
    assert limited.headers["access-control-allow-origin"] == ORIGIN
    assert "retry-after" in limited.headers["access-control-expose-headers"].lower()


# --- request id, logging and unhandled errors --------------------------------------------------


def test_every_response_has_a_unique_request_id(client: TestClient) -> None:
    ids = {client.get("/health").headers["x-request-id"] for _ in range(3)}
    assert len(ids) == 3
    assert client.get("/nope").headers["x-request-id"]


@pytest.mark.parametrize(
    ("method", "path", "body", "status"),
    [
        ("GET", "/health", None, 200),
        ("GET", "/nope", None, 404),
        ("GET", URL, None, 405),
        ("POST", URL, b"{}", 400),
        ("POST", URL, b'{"fileName":"a.pdf","pages":[{"number":1,"text":""}]}', 422),
    ],
)
def test_every_response_is_not_cacheable_and_not_sniffable(
    client: TestClient, method: str, path: str, body: bytes | None, status: int
) -> None:
    response = client.request(
        method, path, content=body, headers={"Content-Type": "application/json"}
    )
    assert response.status_code == status
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["cache-control"] == "no-store"


def test_rejections_before_the_route_carry_the_security_headers_too() -> None:
    limited = TestClient(create_app(make_settings(rate_limit_per_minute=1), FakeAnalyzer()))
    limited.post(URL, json=valid_request())
    too_many = limited.post(URL, json=valid_request())
    assert too_many.status_code == 429
    too_big = TestClient(create_app(make_settings(max_body_bytes=10), FakeAnalyzer()))
    oversized = too_big.post(URL, content=b"x" * 11, headers={"Content-Type": "application/json"})
    assert oversized.status_code == 413
    for response in (too_many, oversized):
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["cache-control"] == "no-store"


def test_an_unhandled_error_response_carries_the_security_headers_too() -> None:
    class Broken:
        async def analyze(self, request: AnalyzeRequest) -> AnalysisResult:
            raise RuntimeError("boom")

    client = TestClient(create_app(make_settings(), Broken()), raise_server_exceptions=False)
    response = client.post(URL, json=valid_request())
    assert response.status_code == 500
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["cache-control"] == "no-store"


def test_client_cannot_choose_the_request_id(client: TestClient) -> None:
    response = client.get("/health", headers={"X-Request-ID": "chosen-by-client"})
    assert response.headers["x-request-id"] != "chosen-by-client"


def test_logs_metadata_only(client: TestClient, caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO, logger="pdf_insight")
    body = {"fileName": "a.pdf", "pages": [{"number": 1, "text": MARKER}]}
    response = client.post(URL, json=body)
    assert response.status_code == 200
    assert MARKER not in caplog.text
    assert response.headers["x-request-id"] in caplog.text
    assert "status=200" in caplog.text
    assert "duration_ms=" in caplog.text


@pytest.mark.parametrize(
    "body",
    [
        {"fileName": MARKER, "pages": "x"},
        {"fileName": "a.pdf", "pages": [{"number": MARKER, "text": MARKER}]},
        {"fileName": "a.pdf", "pages": [{"number": 1, "text": MARKER}, {"number": MARKER}]},
    ],
)
def test_rejected_input_is_not_echoed_or_logged(
    client: TestClient, caplog: pytest.LogCaptureFixture, body: dict[str, Any]
) -> None:
    caplog.set_level(logging.DEBUG)
    response = client.post(URL, json=body)
    assert response.status_code == 400
    assert MARKER not in response.text
    assert MARKER not in caplog.text


def test_unhandled_error_is_a_500_without_details(
    caplog: pytest.LogCaptureFixture,
) -> None:
    class Broken:
        async def analyze(self, request: AnalyzeRequest) -> AnalysisResult:
            raise RuntimeError(f"boom: {MARKER}")

    caplog.set_level(logging.DEBUG)
    client = TestClient(create_app(make_settings(), Broken()))
    response = client.post(URL, json=valid_request(), headers={"Origin": ORIGIN})
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "INTERNAL_ERROR"
    assert MARKER not in response.text
    assert MARKER not in caplog.text
    assert "RuntimeError" in caplog.text  # the type is logged, the message is not
    assert response.headers["access-control-allow-origin"] == ORIGIN
    assert response.headers["x-request-id"]


def test_log_lines_cannot_be_forged_through_the_path(
    client: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO, logger="pdf_insight")
    client.get("/line%0Aforged-entry")
    assert "\nforged-entry" not in caplog.text
