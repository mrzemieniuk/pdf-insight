"""The only module that talks to Gemini (Vertex AI) through the Google Gen AI SDK.

Everything else sees the small ``ModelClient`` protocol, so tests use a scripted fake and never
touch the network. Parameters follow docs/adr/0006-gemini-model-i-parametry.md.
"""

import asyncio
import logging
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Literal, Protocol

from google import genai
from google.genai import errors, types

from app.config import Settings
from app.llm.schema import RESPONSE_SCHEMA

logger = logging.getLogger("pdf_insight.model")

# On thinking models the limit also counts thinking tokens: leave room so that the JSON is not cut.
MAX_OUTPUT_TOKENS = 16_384


class ModelTimeout(Exception):
    """The model did not answer within the time given."""


class ModelUnavailable(Exception):
    """The model service failed or refused the request (quota, permission, outage)."""


@dataclass(frozen=True)
class Turn:
    role: Literal["user", "model"]
    text: str


@dataclass(frozen=True)
class ModelReply:
    text: str | None
    finish_reason: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    thinking_tokens: int | None = None


class ModelClient(Protocol):
    async def generate(
        self, system_instruction: str, turns: Sequence[Turn], timeout_seconds: float
    ) -> ModelReply: ...


class GeminiModelClient:
    def __init__(self, client: genai.Client, model: str) -> None:
        self._client = client
        self._model = model

    @classmethod
    def create(cls, settings: Settings) -> GeminiModelClient:
        # Explicit, never from an environment switch: a missing setting cannot fall back to the
        # Developer API and an API key. Credentials come from Application Default Credentials.
        client = genai.Client(
            enterprise=True,
            project=settings.google_cloud_project,
            location=settings.google_cloud_location,
        )
        return cls(client, settings.gemini_model)

    async def generate(
        self, system_instruction: str, turns: Sequence[Turn], timeout_seconds: float
    ) -> ModelReply:
        contents = [
            types.Content(role=turn.role, parts=[types.Part(text=turn.text)]) for turn in turns
        ]
        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            response_mime_type="application/json",
            response_schema=RESPONSE_SCHEMA,
            thinking_config=types.ThinkingConfig(thinking_level=types.ThinkingLevel.LOW),
            max_output_tokens=MAX_OUTPUT_TOKENS,
            http_options=types.HttpOptions(timeout=max(1, int(timeout_seconds * 1000))),
            # Temperature stays at the default: for Gemini 3 lowering it risks loops (ADR 0006).
        )
        try:
            async with asyncio.timeout(timeout_seconds):
                response = await self._client.aio.models.generate_content(
                    model=self._model, contents=contents, config=config
                )
        except TimeoutError as exc:
            raise ModelTimeout from exc
        except errors.APIError as exc:
            # Only the status code and kind are kept: messages can echo request content.
            logger.warning("model_error status=%s type=%s", exc.code, type(exc).__name__)
            raise ModelUnavailable from exc
        except Exception as exc:
            logger.warning("model_error type=%s", type(exc).__name__)
            raise ModelUnavailable from exc

        candidate = response.candidates[0] if response.candidates else None
        finish = candidate.finish_reason.name if candidate and candidate.finish_reason else None
        usage = response.usage_metadata
        return ModelReply(
            text=response.text or None,
            finish_reason=finish,
            input_tokens=usage.prompt_token_count if usage else None,
            output_tokens=usage.candidates_token_count if usage else None,
            thinking_tokens=usage.thoughts_token_count if usage else None,
        )
