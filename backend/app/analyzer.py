"""The seam between the HTTP layer and the model.

The HTTP layer only knows this protocol. The Gemini implementation arrives in Stage 3b; tests
use a fake. An analyzer reports failures by raising ``app.api.errors.AppError``.
"""

from typing import Protocol

from app.api.models import AnalyzeRequest
from app.schema import AnalysisResult


class Analyzer(Protocol):
    async def analyze(self, request: AnalyzeRequest) -> AnalysisResult: ...
