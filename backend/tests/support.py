"""Test helper that only needs the settings module (no app wiring)."""

from typing import Any

from app.config import Settings

ORIGIN = "https://demo.example"


def make_settings(**overrides: Any) -> Settings:
    """Settings from explicit values only, never from the environment or a .env file."""
    values: dict[str, Any] = {
        "allowed_origins": [ORIGIN],
        "max_body_bytes": 100_000,
        "max_text_chars": 1_000,
        "max_pages": 5,
        "rate_limit_per_minute": 1_000,
        "google_cloud_project": "demo-project-123",
        "google_cloud_location": "eu",
        "gemini_model": "gemini-3.5-flash",
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)
