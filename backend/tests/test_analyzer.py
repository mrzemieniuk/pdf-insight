"""The Gemini analyzer with a scripted model client: retries, time budget, errors, logs."""

import json
import logging
import time
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api.errors import AppError
from app.api.models import AnalyzeRequest, PageText
from app.factory import create_app
from app.llm.analyzer import (
    MAX_ATTEMPTS,
    MIN_RETRY_SECONDS,
    MODEL_TIMEOUT_SECONDS,
    TOTAL_BUDGET_SECONDS,
    GeminiAnalyzer,
)
from app.llm.client import ModelReply, ModelTimeout, ModelUnavailable, Turn
from app.schema import AnalysisResult

from .support import INJECTION, contract_request, make_settings, model_reply

pytestmark = pytest.mark.anyio


@dataclass
class Call:
    system_instruction: str
    turns: list[Turn]
    timeout: float


class Clock:
    def __init__(self) -> None:
        self.now = 100.0

    def __call__(self) -> float:
        return self.now


class Scripted:
    """Returns the scripted outcomes in order; each call takes ``took`` seconds on the clock."""

    def __init__(
        self, outcomes: Sequence[ModelReply | Exception], clock: Clock, took: float = 2.0
    ) -> None:
        self.outcomes = list(outcomes)
        self.clock = clock
        self.took = took
        self.calls: list[Call] = []

    async def generate(
        self, system_instruction: str, turns: Sequence[Turn], timeout_seconds: float
    ) -> ModelReply:
        self.calls.append(Call(system_instruction, list(turns), timeout_seconds))
        self.clock.now += self.took
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, Exception):
            raise outcome
        return outcome


def reply(data: Any = None, **kwargs: Any) -> ModelReply:
    body = model_reply() if data is None else data
    text = body if isinstance(body, str) else json.dumps(body, ensure_ascii=False)
    return ModelReply(
        text=text, finish_reason="STOP", input_tokens=900, output_tokens=200, **kwargs
    )


def analyzer_with(
    outcomes: Sequence[ModelReply | Exception], took: float = 2.0
) -> tuple[GeminiAnalyzer, Scripted]:
    clock = Clock()
    client = Scripted(outcomes, clock, took)
    return GeminiAnalyzer(client, "gemini-3.5-flash", clock), client


def broken_reply() -> dict[str, Any]:
    data = model_reply()
    data["keyPoints"] = ["tylko jeden"]
    return data


async def error_of(analyzer: GeminiAnalyzer) -> AppError:
    with pytest.raises(AppError) as caught:
        await analyzer.analyze(contract_request())
    return caught.value


# --- the happy path ----------------------------------------------------------------------------


async def test_a_good_reply_becomes_a_complete_result() -> None:
    analyzer, client = analyzer_with([reply()])
    result = await analyzer.analyze(contract_request())
    assert isinstance(result, AnalysisResult)
    assert result.document.fileName == "umowa.pdf"  # set by the backend, not the model
    assert result.document.pages == 4
    assert result.document.language == "pl"
    assert result.meta is not None
    assert (result.meta.model, result.meta.promptVersion) == ("gemini-3.5-flash", "analyze_v1")
    assert (result.meta.attempts, result.meta.chunks) == (1, 1)
    assert result.meta.durationMs == 2000
    assert len(client.calls) == 1
    # Round trip through the public schema, as the frontend will validate it.
    AnalysisResult.model_validate(result.model_dump(mode="json", exclude_unset=True))


async def test_a_consistent_document_has_only_the_instruction_warning() -> None:
    result = await analyzer_with([reply()])[0].analyze(contract_request())
    assert [w.code for w in result.warnings] == ["EMBEDDED_INSTRUCTIONS"]
    assert result.warnings[0].pages == [4]


async def test_document_text_only_goes_in_the_user_turn() -> None:
    analyzer, client = analyzer_with([reply()])
    await analyzer.analyze(contract_request())
    call = client.calls[0]
    assert [turn.role for turn in call.turns] == ["user"]
    assert INJECTION in call.turns[0].text
    assert INJECTION not in call.system_instruction
    assert "184 500,00" not in call.system_instruction


async def test_the_first_attempt_gets_the_model_timeout() -> None:
    analyzer, client = analyzer_with([reply()])
    await analyzer.analyze(contract_request())
    assert client.calls[0].timeout == MODEL_TIMEOUT_SECONDS


# --- a long document: one call, nothing dropped (ADR 0010) ------------------------------------


def long_request(pages: int = 132, filler_chars: int = 2_800) -> AnalyzeRequest:
    """The contract pages, then filler up to ``pages``: close to the longest allowed text."""
    head = contract_request().pages
    filler = [
        PageText(number=number, text=f"Strona wypełniająca {number}. " + "x" * filler_chars)
        for number in range(len(head) + 1, pages + 1)
    ]
    return AnalyzeRequest(fileName="duza-umowa.pdf", pages=[*head, *filler])


async def test_a_long_document_is_one_call_with_every_page() -> None:
    analyzer, client = analyzer_with([reply()])
    request = long_request()
    result = await analyzer.analyze(request)
    assert len(client.calls) == 1
    prompt = client.calls[0].turns[0].text
    assert "Strona wypełniająca 132." in prompt  # the last page reached the model
    assert INJECTION in prompt
    assert result.document.pages == 132
    assert result.meta is not None
    assert result.meta.chunks == 1


async def test_a_long_document_keeps_the_page_numbers_of_the_warnings() -> None:
    result = await analyzer_with([reply()])[0].analyze(long_request())
    assert [(w.code, w.pages) for w in result.warnings] == [("EMBEDDED_INSTRUCTIONS", [4])]


async def test_post_processing_a_long_document_is_fast() -> None:
    started = time.monotonic()
    await analyzer_with([reply()])[0].analyze(long_request())
    assert time.monotonic() - started < 3.0


async def test_the_first_attempt_may_use_almost_the_whole_budget() -> None:
    assert MODEL_TIMEOUT_SECONDS <= TOTAL_BUDGET_SECONDS
    assert TOTAL_BUDGET_SECONDS - MODEL_TIMEOUT_SECONDS <= 1.0


# --- planted instructions and invented values (E-01) -------------------------------------------


async def test_an_amount_planted_by_the_document_is_reported_not_removed() -> None:
    data = model_reply()
    data["amounts"].append({"value": 1, "currency": "PLN", "context": "wartość umowy"})
    result = await analyzer_with([reply(data)])[0].analyze(contract_request())
    # "1 PLN" is written in the planted instruction itself, on page 4, which the model flagged.
    # That page cannot confirm it, so the amount is reported with that page.
    warning = next(w for w in result.warnings if w.code == "UNVERIFIED_AMOUNT")
    assert (warning.detail, warning.pages) == ("1 PLN", [4])
    assert any(a.value == 1 for a in result.amounts)  # kept, so the user can see it


async def test_an_invented_date_is_reported() -> None:
    data = model_reply()
    data["dates"].append({"date": "2030-01-01", "context": "wymyślona"})
    result = await analyzer_with([reply(data)])[0].analyze(contract_request())
    assert "UNVERIFIED_DATE" in [w.code for w in result.warnings]


# --- invalid replies and the single retry ------------------------------------------------------


async def test_an_invalid_reply_is_retried_with_the_problems_fed_back() -> None:
    analyzer, client = analyzer_with([reply(broken_reply()), reply()])
    result = await analyzer.analyze(contract_request())
    assert result.meta is not None
    assert result.meta.attempts == 2
    second = client.calls[1].turns
    assert [turn.role for turn in second] == ["user", "model", "user"]
    assert "keyPoints" in second[2].text  # which field was wrong
    assert second[1].text == json.dumps(broken_reply(), ensure_ascii=False)
    assert second[0].text == client.calls[0].turns[0].text  # the same document turn


async def test_two_invalid_replies_are_a_502_and_only_two_calls() -> None:
    analyzer, client = analyzer_with([reply(broken_reply()), reply(broken_reply())])
    error = await error_of(analyzer)
    assert (error.status_code, error.code.value) == (502, "AI_INVALID_RESPONSE")
    assert len(client.calls) == MAX_ATTEMPTS == 2


@pytest.mark.parametrize(
    "bad",
    [
        ModelReply(text=None, finish_reason="MAX_TOKENS"),
        ModelReply(text="", finish_reason="STOP"),
        ModelReply(text="to nie jest JSON", finish_reason="STOP"),
        ModelReply(text="[1, 2, 3]", finish_reason="STOP"),
        ModelReply(text='{"summary": "tylko to"}', finish_reason="STOP"),
    ],
)
async def test_an_unusable_reply_is_retried_and_can_recover(bad: ModelReply) -> None:
    analyzer, client = analyzer_with([bad, reply()])
    result = await analyzer.analyze(contract_request())
    assert result.meta is not None
    assert result.meta.attempts == 2
    assert len(client.calls) == 2


async def test_the_retry_names_a_cut_off_reply() -> None:
    analyzer, client = analyzer_with([ModelReply(text=None, finish_reason="MAX_TOKENS"), reply()])
    await analyzer.analyze(contract_request())
    assert "MAX_TOKENS" in client.calls[1].turns[2].text


async def test_the_repair_message_never_quotes_the_document() -> None:
    data = model_reply()
    data["summary"] = INJECTION  # the model parroted the planted text into a wrong field
    data["keyPoints"] = [INJECTION]
    analyzer, client = analyzer_with([reply(data), reply()])
    await analyzer.analyze(contract_request())
    assert INJECTION not in client.calls[1].turns[2].text


# --- errors and the time budget ----------------------------------------------------------------


async def test_a_timeout_is_a_504_without_a_retry() -> None:
    analyzer, client = analyzer_with([ModelTimeout()])
    error = await error_of(analyzer)
    assert (error.status_code, error.code.value) == (504, "AI_TIMEOUT")
    assert len(client.calls) == 1


async def test_a_timeout_on_the_retry_is_a_504() -> None:
    analyzer, _ = analyzer_with([reply(broken_reply()), ModelTimeout()])
    error = await error_of(analyzer)
    assert (error.status_code, error.code.value) == (504, "AI_TIMEOUT")


async def test_an_unavailable_service_is_a_503() -> None:
    analyzer, client = analyzer_with([ModelUnavailable()])
    error = await error_of(analyzer)
    assert (error.status_code, error.code.value) == (503, "AI_UNAVAILABLE")
    assert len(client.calls) == 1


async def test_no_retry_when_too_little_time_is_left() -> None:
    # The first call used 25 s of the 28 s budget, so another call cannot finish in time.
    analyzer, client = analyzer_with([reply(broken_reply()), reply()], took=25.0)
    error = await error_of(analyzer)
    assert (error.status_code, error.code.value) == (502, "AI_INVALID_RESPONSE")
    assert len(client.calls) == 1


async def test_the_retry_timeout_is_cut_to_the_time_left() -> None:
    analyzer, client = analyzer_with([reply(broken_reply()), reply()], took=14.0)
    await analyzer.analyze(contract_request())
    assert client.calls[0].timeout == MODEL_TIMEOUT_SECONDS
    assert client.calls[1].timeout == pytest.approx(TOTAL_BUDGET_SECONDS - 14.0)


async def test_the_retry_needs_at_least_the_minimum_time_left() -> None:
    just_under = TOTAL_BUDGET_SECONDS - MIN_RETRY_SECONDS + 1  # leaves one second too little
    analyzer, client = analyzer_with([reply(broken_reply()), reply()], took=just_under)
    error = await error_of(analyzer)
    assert error.status_code == 502
    assert len(client.calls) == 1


# --- logs --------------------------------------------------------------------------------------


async def test_logs_hold_metadata_only(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.DEBUG)
    data = model_reply()
    data["summary"] = "Streszczenie z TAJNYM-FRAGMENTEM. Drugie zdanie. Trzecie zdanie."
    analyzer, _ = analyzer_with([reply(broken_reply()), reply(data)])
    await analyzer.analyze(contract_request())
    text = caplog.text
    assert "analysis_done" in text
    assert "model=gemini-3.5-flash" in text
    assert "attempts=2" in text
    assert "input_tokens=1800" in text
    assert "TAJNYM-FRAGMENTEM" not in text
    assert INJECTION not in text
    assert "184 500" not in text
    assert "tylko jeden" not in text  # nor the invalid reply


# --- through the HTTP layer --------------------------------------------------------------------


def post(analyzer: GeminiAnalyzer) -> Any:
    client = TestClient(create_app(make_settings(), analyzer))
    body = {
        "fileName": "umowa.pdf",
        "pages": [{"number": p.number, "text": p.text} for p in contract_request().pages],
    }
    return client.post("/api/analyze", json=body)


def test_the_endpoint_returns_the_analysis() -> None:
    response = post(analyzer_with([reply()])[0])
    assert response.status_code == 200
    body = response.json()
    assert body["meta"]["promptVersion"] == "analyze_v1"
    assert body["document"]["pages"] == 4
    assert [w["code"] for w in body["warnings"]] == ["EMBEDDED_INSTRUCTIONS"]
    assert all("detail" not in w for w in body["warnings"])  # no null for unset optional fields


@pytest.mark.parametrize(
    ("outcomes", "status", "code"),
    [
        ([reply(broken_reply()), reply(broken_reply())], 502, "AI_INVALID_RESPONSE"),
        ([ModelUnavailable()], 503, "AI_UNAVAILABLE"),
        ([ModelTimeout()], 504, "AI_TIMEOUT"),
    ],
)
def test_the_endpoint_maps_model_failures(
    outcomes: list[ModelReply | Exception], status: int, code: str
) -> None:
    response = post(analyzer_with(outcomes)[0])
    assert response.status_code == status
    assert response.json()["error"]["code"] == code
