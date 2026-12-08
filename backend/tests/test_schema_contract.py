"""Contract test: the same fixtures as frontend/src/lib/schema.test.ts (see fixtures/results/)."""

import json
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from app.schema import AnalysisResult, is_valid_iso_date, is_valid_iso_datetime

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "results"
VALID = sorted((FIXTURES / "valid").glob("*.json"))
INVALID = sorted((FIXTURES / "invalid").glob("*.json"))


def load(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def load_valid(name: str) -> Any:
    return load(FIXTURES / "valid" / name)


def test_finds_the_fixture_files() -> None:
    assert len(VALID) >= 5
    assert len(INVALID) >= 30


@pytest.mark.parametrize("path", VALID, ids=lambda p: p.name)
def test_accepts_valid_fixture(path: Path) -> None:
    AnalysisResult.model_validate(load(path))


@pytest.mark.parametrize("path", INVALID, ids=lambda p: p.name)
def test_rejects_invalid_fixture(path: Path) -> None:
    with pytest.raises(ValidationError):
        AnalysisResult.model_validate(load(path))


def test_defaults_warnings_to_an_empty_list_and_meta_to_none() -> None:
    parsed = AnalysisResult.model_validate(load_valid("brief-shape-no-warnings-no-meta.json"))
    assert parsed.warnings == []
    assert parsed.meta is None


def test_ignores_unknown_fields_instead_of_failing() -> None:
    parsed = AnalysisResult.model_validate(
        load_valid("future-fields-and-unknown-warning-code.json")
    )
    assert not hasattr(parsed, "futureField")
    assert parsed.warnings[0].code == "FUTURE_CODE_V2"


@pytest.mark.parametrize(
    "value", ["2026-03-12", "2024-02-29", "2000-02-29", "1000-01-01", "9999-12-31"]
)
def test_accepts_iso_date(value: str) -> None:
    assert is_valid_iso_date(value)


@pytest.mark.parametrize(
    "value",
    [
        "2026-02-29",
        "1900-02-29",
        "2026-04-31",
        "2026-00-10",
        "2026-13-01",
        "2026-01-00",
        "0999-12-31",
        "20260312",
        "12.03.2026",
        "2026-3-12",
        "2026-03-12T10:00:00Z",
        "2026-03-12\n",
        "٢٠٢٦-٠٣-١٢",
        "",
    ],
)
def test_rejects_iso_date(value: str) -> None:
    assert not is_valid_iso_date(value)


@pytest.mark.parametrize(
    "value",
    ["2026-12-08T10:00:00Z", "2026-01-15T09:30:00.250+01:00", "2026-12-08T23:59:59-05:30"],
)
def test_accepts_iso_datetime(value: str) -> None:
    assert is_valid_iso_datetime(value)


@pytest.mark.parametrize(
    "value",
    [
        "2026-12-08T10:00:00",
        "2026-12-08",
        "2026-12-08 10:00:00Z",
        "2026-02-30T10:00:00Z",
        "2026-12-08T24:00:00Z",
        "2026-12-08T10:60:00Z",
    ],
)
def test_rejects_iso_datetime(value: str) -> None:
    assert not is_valid_iso_datetime(value)
