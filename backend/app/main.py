"""Entrypoint: ``uv run fastapi dev app/main.py``.

Settings are read from the environment. If any is missing the import fails, so the service
never starts half configured. The Gemini client needs Application Default Credentials.
Tests import ``app.factory.create_app`` instead.
"""

from app.config import Settings
from app.factory import create_app
from app.llm.analyzer import GeminiAnalyzer
from app.llm.client import GeminiModelClient

_settings = Settings()  # values come from the environment
app = create_app(
    _settings,
    GeminiAnalyzer(GeminiModelClient.create(_settings), _settings.gemini_model),
)
