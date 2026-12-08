"""HTTP routes: POST /api/analyze and GET /healthz."""

from fastapi import APIRouter

from app.analyzer import Analyzer
from app.api.errors import AppError, ErrorCode
from app.api.models import AnalyzeRequest
from app.config import Settings
from app.schema import AnalysisResult


def create_router(settings: Settings, analyzer: Analyzer | None) -> APIRouter:
    router = APIRouter()

    @router.get("/healthz")
    async def healthz() -> dict[str, str]:
        # No model call: this only says the process is up.
        return {"status": "ok"}

    @router.post("/api/analyze", response_model=AnalysisResult)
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
