"""HTTP routes: POST /api/analyze and GET /health."""

from fastapi import APIRouter

from app.analyzer import Analyzer
from app.api.errors import AppError, ErrorCode
from app.api.models import AnalyzeRequest
from app.config import Settings
from app.schema import AnalysisResult


def create_router(settings: Settings, analyzer: Analyzer | None) -> APIRouter:
    router = APIRouter()

    # Not /healthz: Cloud Run answers that path itself and never forwards it to the container.
    @router.get("/health")
    async def health() -> dict[str, str]:
        # No model call: this only says the process is up.
        return {"status": "ok"}

    # exclude_unset: optional fields that were never set (a warning without ``detail``) are left out
    # instead of sent as null, which the frontend schema would reject. Required nullable fields
    # such as document.title are always set explicitly, so they stay in the response.
    @router.post("/api/analyze", response_model=AnalysisResult, response_model_exclude_unset=True)
    async def analyze(payload: AnalyzeRequest) -> AnalysisResult:
        if len(payload.pages) > settings.max_pages:
            raise AppError(413, ErrorCode.PAYLOAD_TOO_LARGE, "The document has too many pages.")
        total_chars = sum(len(page.text) for page in payload.pages)
        if total_chars > settings.max_text_chars:
            raise AppError(413, ErrorCode.PAYLOAD_TOO_LARGE, "The document text is too long.")
        if not any(page.text.strip() for page in payload.pages):
            raise AppError(422, ErrorCode.NO_TEXT, "None of the pages contains text.")
        if analyzer is None:
            raise AppError(503, ErrorCode.AI_UNAVAILABLE, "Analysis is not available.")
        return await analyzer.analyze(payload)

    return router
