"""The SDK wrapper, with a stub in place of the Gen AI client: no network, no credentials."""

import asyncio
import logging
from types import SimpleNamespace
from typing import Any

import pytest
from google.genai import errors, types

from app.llm.client import (
    MAX_OUTPUT_TOKENS,
    GeminiModelClient,
    ModelTimeout,
    ModelUnavailable,
    Turn,
)
from app.llm.schema import RESPONSE_SCHEMA

from .support import make_settings

# anyio ships a pytest plugin (it is already a dependency of Starlette): no extra package needed.
pytestmark = pytest.mark.anyio


def response(text: str | None = '{"ok": true}', finish: types.FinishReason | None = None) -> Any:
    candidates = [
        types.Candidate(
            content=types.Content(role="model", parts=[types.Part(text=text)]) if text else None,
            finish_reason=finish or types.FinishReason.STOP,
        )
    ]
    usage = types.GenerateContentResponseUsageMetadata(
        prompt_token_count=1200, candidates_token_count=300, thoughts_token_count=40
    )
    return types.GenerateContentResponse(candidates=candidates, usage_metadata=usage)


class Stub:
    """Stands in for ``genai.Client``: records the call and returns, raises or sleeps."""

    def __init__(self, result: Any = None, error: Exception | None = None, delay: float = 0.0):
        self.calls: list[dict[str, Any]] = []
        self._result, self._error, self._delay = result, error, delay
        self.aio = SimpleNamespace(models=SimpleNamespace(generate_content=self._generate))

    async def _generate(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        if self._delay:
            await asyncio.sleep(self._delay)
        if self._error:
            raise self._error
        return self._result


def make(stub: Stub) -> GeminiModelClient:
    return GeminiModelClient(stub, "gemini-3.5-flash")  # type: ignore[arg-type]


TURNS = [Turn("user", "dokument")]


async def test_sends_the_documented_parameters() -> None:
    stub = Stub(response())
    await make(stub).generate("zasady", TURNS, 20.0)
    call = stub.calls[0]
    config = call["config"]
    assert call["model"] == "gemini-3.5-flash"
    assert config.system_instruction == "zasady"
    assert config.response_mime_type == "application/json"
    assert config.response_schema == RESPONSE_SCHEMA
    assert config.thinking_config.thinking_level == types.ThinkingLevel.LOW
    assert config.thinking_config.thinking_budget is None  # deprecated for Gemini 3
    assert config.temperature is None  # the default stays (ADR 0006)
    assert config.max_output_tokens == MAX_OUTPUT_TOKENS
    assert config.http_options.timeout == 20_000


async def test_sends_the_turns_with_their_roles() -> None:
    stub = Stub(response())
    turns = [Turn("user", "a"), Turn("model", "b"), Turn("user", "c")]
    await make(stub).generate("s", turns, 5.0)
    contents = stub.calls[0]["contents"]
    assert [(c.role, c.parts[0].text) for c in contents] == [
        ("user", "a"),
        ("model", "b"),
        ("user", "c"),
    ]


async def test_returns_text_finish_reason_and_token_counts() -> None:
    reply = await make(Stub(response())).generate("s", TURNS, 5.0)
    assert reply.text == '{"ok": true}'
    assert reply.finish_reason == "STOP"
    assert (reply.input_tokens, reply.output_tokens, reply.thinking_tokens) == (1200, 300, 40)


async def test_an_empty_reply_has_no_text() -> None:
    reply = await make(Stub(response(None, types.FinishReason.MAX_TOKENS))).generate(
        "s", TURNS, 5.0
    )
    assert reply.text is None
    assert reply.finish_reason == "MAX_TOKENS"


async def test_a_response_without_candidates_is_an_empty_reply() -> None:
    reply = await make(Stub(types.GenerateContentResponse())).generate("s", TURNS, 5.0)
    assert reply.text is None
    assert reply.finish_reason is None


async def test_a_slow_model_is_cut_off_at_the_timeout() -> None:
    with pytest.raises(ModelTimeout):
        await make(Stub(response(), delay=1.0)).generate("s", TURNS, 0.05)


async def test_api_errors_become_unavailable_and_the_message_is_not_logged(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    error = errors.APIError(503, {"error": {"message": "echoes TAJNY-FRAGMENT"}})
    with pytest.raises(ModelUnavailable):
        await make(Stub(error=error)).generate("s", TURNS, 5.0)
    assert "status=503" in caplog.text
    assert "TAJNY-FRAGMENT" not in caplog.text


async def test_any_other_failure_becomes_unavailable_without_its_message(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.DEBUG)
    with pytest.raises(ModelUnavailable):
        await make(Stub(error=RuntimeError("TAJNY-FRAGMENT"))).generate("s", TURNS, 5.0)
    assert "RuntimeError" in caplog.text
    assert "TAJNY-FRAGMENT" not in caplog.text


def test_the_client_is_created_for_vertex_without_an_api_key(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen: dict[str, Any] = {}

    def fake_client(**kwargs: Any) -> object:
        seen.update(kwargs)
        return object()

    monkeypatch.setattr("app.llm.client.genai.Client", fake_client)
    GeminiModelClient.create(make_settings(google_cloud_project="demo-project-123"))
    assert seen == {"enterprise": True, "project": "demo-project-123", "location": "eu"}
