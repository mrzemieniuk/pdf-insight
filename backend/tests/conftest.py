"""Shared test helpers: settings, a fake analyzer and a ready client."""

import json
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.models import AnalyzeRequest
from app.factory import create_app
from app.schema import AnalysisResult

from .support import make_settings

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "results" / "valid"


def valid_request(pages: int = 2) -> dict[str, Any]:
    return {
        "fileName": "umowa.pdf",
        "pages": [{"number": n, "text": f"Tekst strony {n}."} for n in range(1, pages + 1)],
    }


class FakeAnalyzer:
    """Returns a valid result and remembers the requests it received."""

    def __init__(self) -> None:
        self.requests: list[AnalyzeRequest] = []
        self.result = AnalysisResult.model_validate(
            json.loads((FIXTURES / "full-contract-with-warnings.json").read_text(encoding="utf-8"))
        )

    async def analyze(self, request: AnalyzeRequest) -> AnalysisResult:
        self.requests.append(request)
        return self.result


@pytest.fixture
def analyzer() -> FakeAnalyzer:
    return FakeAnalyzer()


@pytest.fixture
def app(analyzer: FakeAnalyzer) -> FastAPI:
    return create_app(make_settings(), analyzer)


@pytest.fixture
def client(app: FastAPI) -> TestClient:
    return TestClient(app)
