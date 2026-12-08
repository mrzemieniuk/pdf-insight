"""The Gemini analyzer: prompt, call, validation, one retry, post-processing.

Time budget: the whole request must fit in 30 s end to end. One attempt gets at most
``MODEL_TIMEOUT_SECONDS``. The retry after an invalid reply only starts when enough time is left.
Only metadata is logged: never document text or model output.
"""

import json
import logging
import time
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from pydantic import ValidationError

from app.api.errors import AppError, ErrorCode
from app.api.models import AnalyzeRequest
from app.llm.client import ModelClient, ModelReply, ModelTimeout, ModelUnavailable, Turn
from app.llm.schema import ModelOutput, assemble_result
from app.postprocess import build_warnings
from app.prompts import PROMPT_VERSION, build_prompt, build_repair_message
from app.schema import AnalysisResult, Meta

logger = logging.getLogger("pdf_insight.analysis")

TOTAL_BUDGET_SECONDS = 28.0  # a margin under the 30 s the user waits at most
# A long document can take the model up to ~25 s (ADR 0010), so the first attempt may use almost
# the whole budget; the retry rule below keeps a second attempt from running past it.
MODEL_TIMEOUT_SECONDS = 27.0
MIN_RETRY_SECONDS = 12.0
MAX_ATTEMPTS = 2
MAX_PROBLEMS = 10


def _problems(reply: ModelReply) -> tuple[ModelOutput | None, list[str]]:
    """Parse and validate a reply. Problems never quote the reply or the document."""
    if not reply.text:
        reason = reply.finish_reason or "unknown"
        return None, [f"The reply was empty or cut off (finish reason: {reason})."]
    try:
        data: Any = json.loads(reply.text)
    except json.JSONDecodeError:
        return None, ["The reply is not valid JSON."]
    if not isinstance(data, dict):
        return None, ["The reply must be a JSON object."]
    try:
        return ModelOutput.model_validate(data), []
    except ValidationError as exc:
        lines = [
            f"{'.'.join(str(part) for part in error['loc'])}: {error['msg']}"
            for error in exc.errors()[:MAX_PROBLEMS]
        ]
        return None, lines


class GeminiAnalyzer:
    def __init__(
        self,
        client: ModelClient,
        model: str,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._client = client
        self._model = model
        self._clock = clock

    async def analyze(self, request: AnalyzeRequest) -> AnalysisResult:
        started = self._clock()
        deadline = started + TOTAL_BUDGET_SECONDS
        prompt = build_prompt(request.pages)
        turns = [Turn("user", prompt.document_message)]
        input_tokens = output_tokens = 0

        for attempt in range(1, MAX_ATTEMPTS + 1):
            timeout = min(MODEL_TIMEOUT_SECONDS, deadline - self._clock())
            try:
                reply = await self._client.generate(prompt.system_instruction, turns, timeout)
            except ModelTimeout:
                logger.warning("analysis_failed reason=timeout attempt=%s", attempt)
                raise AppError(504, ErrorCode.AI_TIMEOUT, "The analysis took too long.") from None
            except ModelUnavailable:
                logger.warning("analysis_failed reason=unavailable attempt=%s", attempt)
                raise AppError(
                    503, ErrorCode.AI_UNAVAILABLE, "The analysis service is unavailable."
                ) from None

            input_tokens += reply.input_tokens or 0
            output_tokens += (reply.output_tokens or 0) + (reply.thinking_tokens or 0)
            output, problems = _problems(reply)

            if output is not None:
                return self._finish(request, output, attempt, started, input_tokens, output_tokens)

            logger.warning(
                "invalid_reply attempt=%s problems=%s finish_reason=%s",
                attempt,
                len(problems),
                reply.finish_reason,
            )
            out_of_time = deadline - self._clock() < MIN_RETRY_SECONDS
            if attempt == MAX_ATTEMPTS or out_of_time:
                raise AppError(
                    502,
                    ErrorCode.AI_INVALID_RESPONSE,
                    "The analysis result was not valid.",
                )
            turns = [
                *turns,
                Turn("model", reply.text or ""),
                Turn("user", build_repair_message(problems)),
            ]

        raise AssertionError("unreachable")  # the loop always returns or raises

    def _finish(
        self,
        request: AnalyzeRequest,
        output: ModelOutput,
        attempts: int,
        started: float,
        input_tokens: int,
        output_tokens: int,
    ) -> AnalysisResult:
        warnings = build_warnings(request.pages, output)
        duration_ms = round((self._clock() - started) * 1000)
        meta = Meta(
            model=self._model,
            promptVersion=PROMPT_VERSION,
            processedAt=datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            durationMs=duration_ms,
            chunks=1,
            attempts=attempts,
        )
        logger.info(
            "analysis_done model=%s attempts=%s duration_ms=%s input_tokens=%s "
            "output_tokens=%s warnings=%s",
            self._model,
            attempts,
            duration_ms,
            input_tokens,
            output_tokens,
            ",".join(warning.code for warning in warnings) or "-",
        )
        return assemble_result(output, request.fileName, len(request.pages), warnings, meta)
