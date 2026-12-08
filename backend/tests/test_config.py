import pytest
from pydantic import ValidationError

from app.config import Settings

from .support import make_settings

ENV = {
    "ALLOWED_ORIGINS": "https://demo.example",
    "MAX_BODY_BYTES": "3000000",
    "MAX_TEXT_CHARS": "400000",
    "MAX_PAGES": "300",
    "RATE_LIMIT_PER_MINUTE": "10",
    "GOOGLE_CLOUD_PROJECT": "demo-project-123",
    "GOOGLE_CLOUD_LOCATION": "eu",
    "GEMINI_MODEL": "gemini-3.5-flash",
}


def test_reads_every_value_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    settings = Settings(_env_file=None)
    assert settings.allowed_origins == ["https://demo.example"]
    assert settings.max_body_bytes == 3_000_000
    assert settings.rate_limit_per_minute == 10


@pytest.mark.parametrize("missing", sorted(ENV))
def test_missing_value_stops_the_application(monkeypatch: pytest.MonkeyPatch, missing: str) -> None:
    for name, value in ENV.items():
        if name != missing:
            monkeypatch.setenv(name, value)
    monkeypatch.delenv(missing, raising=False)
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_splits_a_comma_separated_origin_list(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in ENV.items():
        monkeypatch.setenv(name, value)
    monkeypatch.setenv("ALLOWED_ORIGINS", "http://localhost:5173, https://demo.example")
    settings = Settings(_env_file=None)
    assert settings.allowed_origins == ["http://localhost:5173", "https://demo.example"]


@pytest.mark.parametrize(
    "origin",
    [
        "*",
        "",
        "demo.example",
        "https://demo.example/",
        "https://demo.example/app",
        "https://*.example",
        "ftp://demo.example",
        "https://demo.example, *",
    ],
)
def test_rejects_unsafe_origins(origin: str) -> None:
    with pytest.raises(ValidationError):
        make_settings(allowed_origins=origin)


@pytest.mark.parametrize(
    "name", ["max_body_bytes", "max_text_chars", "max_pages", "rate_limit_per_minute"]
)
@pytest.mark.parametrize("value", [0, -1])
def test_rejects_non_positive_limits(name: str, value: int) -> None:
    with pytest.raises(ValidationError):
        make_settings(**{name: value})


@pytest.mark.parametrize(
    "project", ["", "Bad_Project", "UPPER-case-1", "short", "-starts-bad-1", "ends-bad-1-"]
)
def test_rejects_invalid_project_ids(project: str) -> None:
    with pytest.raises(ValidationError):
        make_settings(google_cloud_project=project)


@pytest.mark.parametrize("location", ["", "EU", "europe west4", "eu/", "x"])
def test_rejects_invalid_locations(location: str) -> None:
    with pytest.raises(ValidationError):
        make_settings(google_cloud_location=location)


@pytest.mark.parametrize("model", ["", "gpt-4", "Gemini-3.5-flash", "gemini-3.5 flash", "gemini-"])
def test_rejects_invalid_model_names(model: str) -> None:
    with pytest.raises(ValidationError):
        make_settings(gemini_model=model)


@pytest.mark.parametrize("location", ["eu", "us", "global", "europe-west4", "europe-central2"])
def test_accepts_known_locations(location: str) -> None:
    assert make_settings(google_cloud_location=location).google_cloud_location == location
