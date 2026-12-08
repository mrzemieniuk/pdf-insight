"""Pieces shared by the manual runs against the real model (not part of pytest, not run in CI)."""

from collections.abc import Sequence
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

from app.api.models import PageText
from app.llm.client import ModelClient, ModelReply, Turn

REPO_ROOT = Path(__file__).resolve().parents[3]
EVAL_DOCUMENTS = REPO_ROOT / "fixtures" / "evals"


class EvalEnv(BaseSettings):
    """Project and location for Vertex AI, from the environment or ``backend/.env``."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    google_cloud_project: str
    google_cloud_location: str


class Recorder:
    """Wraps a model client to add up token counts, which the analyzer only logs."""

    def __init__(self, inner: ModelClient) -> None:
        self.inner = inner
        self.input_tokens = 0
        self.output_tokens = 0

    async def generate(
        self, system_instruction: str, turns: Sequence[Turn], timeout_seconds: float
    ) -> ModelReply:
        reply = await self.inner.generate(system_instruction, turns, timeout_seconds)
        self.input_tokens += reply.input_tokens or 0
        self.output_tokens += (reply.output_tokens or 0) + (reply.thinking_tokens or 0)
        return reply


def read_pages(path: Path) -> list[PageText]:
    """Plain text with the pages separated by a form feed, which is what ``pdftotext`` writes."""
    chunks = path.read_text(encoding="utf-8").split("\f")
    if chunks and not chunks[-1].strip():
        chunks = chunks[:-1]  # pdftotext ends the file with a form feed
    return [PageText(number=n, text=text) for n, text in enumerate(chunks, start=1)]
