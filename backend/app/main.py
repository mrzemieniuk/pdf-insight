"""Entrypoint: ``uv run fastapi dev app/main.py``.

Settings are read from the environment. If any is missing the import fails, so the service
never starts half configured. Tests import ``app.factory.create_app`` instead.
"""

from app.config import Settings
from app.factory import create_app

app = create_app(Settings())  # values come from the environment
