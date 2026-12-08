import json
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.errors import AppError, ErrorCode
from app.api.models import AnalyzeRequest
from app.factory import create_app
from app.schema import AnalysisResult

from .conftest import FIXTURES, FakeAnalyzer, valid_request
from .support import make_settings

URL = "/api/analyze"


def assert_error(response: Any, status: int, code: ErrorCode) -> None:
    assert response.status_code == status
    assert response.json() == {
        "error": {"code": code.value, "message": response.json()["error"]["message"]}
    }
    assert response.json()["error"]["message"]


def test_health(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_analyze_returns_a_valid_result(client: TestClient, analyzer: FakeAnalyzer) -> None:
    response = client.post(URL, json=valid_request())
    assert response.status_code == 200
    # The body is a valid result under the shared schema.
    AnalysisResult.model_validate(response.json())
    assert response.json()["document"]["language"] == "pl"


def test_the_response_equals_the_shared_fixture_exactly(
    client: TestClient, analyzer: FakeAnalyzer
) -> None:
    # No extra nulls: the frontend schema rejects "detail": null and "pages": null.
    expected = json.loads((FIXTURES / "full-contract-with-warnings.json").read_text("utf-8"))
    assert client.post(URL, json=valid_request()).json() == expected


def test_analyze_hands_the_parsed_request_to_the_analyzer(
    client: TestClient, analyzer: FakeAnalyzer
) -> None:
    client.post(URL, json=valid_request(pages=3))
    assert len(analyzer.requests) == 1
    received = analyzer.requests[0]
    assert received.fileName == "umowa.pdf"
    assert [page.number for page in received.pages] == [1, 2, 3]


def test_unknown_request_fields_are_ignored(client: TestClient) -> None:
    body = {**valid_request(), "extra": "ignored"}
    assert client.post(URL, json=body).status_code == 200


def test_analyze_without_analyzer_is_unavailable() -> None:
    client = TestClient(create_app(make_settings()))
    assert_error(client.post(URL, json=valid_request()), 503, ErrorCode.AI_UNAVAILABLE)


def test_analyzer_errors_keep_their_status_and_code(app: FastAPI) -> None:
    class Failing:
        async def analyze(self, request: AnalyzeRequest) -> AnalysisResult:
            raise AppError(502, ErrorCode.AI_INVALID_RESPONSE, "The model reply was invalid.")

    client = TestClient(create_app(make_settings(), Failing()))
    assert_error(client.post(URL, json=valid_request()), 502, ErrorCode.AI_INVALID_RESPONSE)


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"fileName": "a.pdf"},
        {"pages": [{"number": 1, "text": "x"}]},
        {"fileName": "", "pages": [{"number": 1, "text": "x"}]},
        {"fileName": "a.pdf", "pages": []},
        {"fileName": "a.pdf", "pages": "text"},
        {"fileName": "a.pdf", "pages": [{"number": "1", "text": "x"}]},
        {"fileName": "a.pdf", "pages": [{"number": 1, "text": 5}]},
        {"fileName": "a.pdf", "pages": [{"number": 1}]},
        {"fileName": "a.pdf", "pages": [{"number": 0, "text": "x"}]},
        {"fileName": "a.pdf", "pages": [{"number": 2, "text": "x"}]},
        {
            "fileName": "a.pdf",
            "pages": [{"number": 1, "text": "x"}, {"number": 1, "text": "y"}],
        },
        {
            "fileName": "a.pdf",
            "pages": [{"number": 2, "text": "x"}, {"number": 1, "text": "y"}],
        },
        {
            "fileName": "a.pdf",
            "pages": [{"number": 1, "text": "x"}, {"number": 3, "text": "y"}],
        },
        {"fileName": 7, "pages": [{"number": 1, "text": "x"}]},
        [],
        "text",
        None,
    ],
)
def test_malformed_body_is_a_400(client: TestClient, body: Any) -> None:
    assert_error(client.post(URL, json=body), 400, ErrorCode.INVALID_REQUEST)


def test_invalid_json_is_a_400(client: TestClient) -> None:
    response = client.post(URL, content=b"{not json", headers={"Content-Type": "application/json"})
    assert_error(response, 400, ErrorCode.INVALID_REQUEST)


def test_wrong_content_type_is_a_400(client: TestClient) -> None:
    response = client.post(
        URL, content=json.dumps(valid_request()), headers={"Content-Type": "text/plain"}
    )
    assert_error(response, 400, ErrorCode.INVALID_REQUEST)


def test_too_many_pages_is_a_413(client: TestClient) -> None:
    # The test settings allow 5 pages.
    assert_error(client.post(URL, json=valid_request(pages=6)), 413, ErrorCode.PAYLOAD_TOO_LARGE)
    assert client.post(URL, json=valid_request(pages=5)).status_code == 200


def test_too_much_text_is_a_413(client: TestClient) -> None:
    # The test settings allow 1000 characters in total.
    body = {"fileName": "a.pdf", "pages": [{"number": 1, "text": "a" * 1_001}]}
    assert_error(client.post(URL, json=body), 413, ErrorCode.PAYLOAD_TOO_LARGE)
    body["pages"] = [{"number": 1, "text": "a" * 1_000}]
    assert client.post(URL, json=body).status_code == 200


def test_text_is_counted_in_characters_not_bytes(client: TestClient) -> None:
    body = {"fileName": "a.pdf", "pages": [{"number": 1, "text": "ł" * 1_000}]}
    assert client.post(URL, json=body).status_code == 200


@pytest.mark.parametrize("text", ["", "   ", "\n\t \n"])
def test_pages_without_text_are_a_422(client: TestClient, text: str) -> None:
    body = {
        "fileName": "a.pdf",
        "pages": [{"number": 1, "text": text}, {"number": 2, "text": text}],
    }
    assert_error(client.post(URL, json=body), 422, ErrorCode.NO_TEXT)


def test_one_page_with_text_is_enough(client: TestClient) -> None:
    body = {
        "fileName": "a.pdf",
        "pages": [{"number": 1, "text": ""}, {"number": 2, "text": "Treść."}],
    }
    assert client.post(URL, json=body).status_code == 200


def test_unknown_path_is_a_formatted_404(client: TestClient) -> None:
    assert_error(client.get("/nope"), 404, ErrorCode.NOT_FOUND)


def test_wrong_method_is_a_formatted_405(client: TestClient) -> None:
    response = client.get(URL)
    assert_error(response, 405, ErrorCode.METHOD_NOT_ALLOWED)
    assert response.headers["allow"] == "POST"


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_api_documentation_is_disabled(client: TestClient, path: str) -> None:
    assert_error(client.get(path), 404, ErrorCode.NOT_FOUND)


def test_a_request_without_the_ocr_field_still_works_and_the_field_is_optional(
    client: TestClient,
) -> None:
    body = valid_request()
    assert all("ocr" not in page for page in body["pages"])
    assert client.post("/api/analyze", json=body).status_code == 200
    with_flag = {**body, "pages": [{**page, "ocr": True} for page in body["pages"]]}
    assert client.post("/api/analyze", json=with_flag).status_code == 200


def test_the_ocr_field_must_be_a_boolean(client: TestClient) -> None:
    body = valid_request()
    body["pages"][0]["ocr"] = "tak"
    response = client.post("/api/analyze", json=body)
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_REQUEST"
