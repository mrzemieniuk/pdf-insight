"""Result schema.

Mirror of frontend/src/lib/schema.ts. Rules: docs/ARCHITECTURE.md ("Reguły schematu wyniku").
Both implementations are checked against the same files in fixtures/results/.

Unknown fields are ignored (forward compatibility). New fields must be optional or defaulted.
Validation is strict: no type coercion (a number in quotes is an error). Regular expressions use
explicit ASCII classes and ``fullmatch`` so that they behave like the JavaScript ones.
"""

import re
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

MIN_YEAR = 1000

_DATE = re.compile(r"([0-9]{4})-([0-9]{2})-([0-9]{2})")
_DATE_TIME = re.compile(
    r"([0-9]{4}-[0-9]{2}-[0-9]{2})T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](\.[0-9]+)?"
    r"(Z|[+-]([01][0-9]|2[0-3]):[0-5][0-9])"
)
_LANGUAGE = re.compile(r"[a-z]{2}")
_CURRENCY = re.compile(r"[A-Z]{3}")
_WARNING_CODE = re.compile(r"[A-Z][A-Z0-9_]*")


def _is_leap_year(year: int) -> bool:
    return (year % 4 == 0 and year % 100 != 0) or year % 400 == 0


def _days_in_month(year: int, month: int) -> int:
    if month == 2:
        return 29 if _is_leap_year(year) else 28
    return 30 if month in (4, 6, 9, 11) else 31


def is_valid_iso_date(value: str) -> bool:
    """Only ``YYYY-MM-DD`` with a real calendar day and a year of 1000-9999."""
    match = _DATE.fullmatch(value)
    if match is None:
        return False
    year, month, day = (int(group) for group in match.groups())
    return year >= MIN_YEAR and 1 <= month <= 12 and 1 <= day <= _days_in_month(year, month)


def is_valid_iso_datetime(value: str) -> bool:
    """ISO 8601 date and time with an explicit time zone (``Z`` or ``±HH:MM``)."""
    match = _DATE_TIME.fullmatch(value)
    return match is not None and is_valid_iso_date(match.group(1))


def _check(predicate: re.Pattern[str], message: str) -> AfterValidator:
    def validate(value: str) -> str:
        if predicate.fullmatch(value) is None:
            raise ValueError(message)
        return value

    return AfterValidator(validate)


def _check_date(value: str) -> str:
    if not is_valid_iso_date(value):
        raise ValueError("Expected a date as YYYY-MM-DD")
    return value


def _check_datetime(value: str) -> str:
    if not is_valid_iso_datetime(value):
        raise ValueError("Expected ISO 8601 date and time with a time zone")
    return value


def _text(max_length: int) -> StringConstraints:
    return StringConstraints(min_length=1, max_length=max_length)


type DocumentType = Literal["faktura", "umowa", "oferta", "raport", "inne"]

IsoDate = Annotated[str, AfterValidator(_check_date)]
IsoDateTime = Annotated[str, AfterValidator(_check_datetime)]
Language = Annotated[str, _check(_LANGUAGE, "Expected two lowercase letters (ISO 639-1)")]
Currency = Annotated[str, _check(_CURRENCY, "Expected three uppercase letters (ISO 4217)")]
WarningCode = Annotated[
    str, StringConstraints(max_length=64), _check(_WARNING_CODE, "Expected UPPER_SNAKE_CASE")
]

Text100 = Annotated[str, _text(100)]
Text200 = Annotated[str, _text(200)]
Text255 = Annotated[str, _text(255)]
Text300 = Annotated[str, _text(300)]
Text2000 = Annotated[str, _text(2000)]


class _StrictModel(BaseModel):
    model_config = ConfigDict(strict=True, extra="ignore")


class DocumentInfo(_StrictModel):
    fileName: Text255  # noqa: N815 - JSON keys are camelCase by contract
    pages: Annotated[int, Field(ge=1)]
    language: Language
    type: DocumentType
    title: Text300 | None
    date: IsoDate | None


class Entities(_StrictModel):
    organizations: Annotated[list[Text200], Field(max_length=100)]
    people: Annotated[list[Text200], Field(max_length=100)]


class Amount(_StrictModel):
    value: Annotated[float, Field(allow_inf_nan=False)]
    currency: Currency
    context: Text200


class DateEntry(_StrictModel):
    date: IsoDate
    context: Text200


class ResultWarning(_StrictModel):
    code: WarningCode
    pages: list[Annotated[int, Field(ge=1)]] | None = None
    detail: Annotated[str, Field(max_length=300)] | None = None


class Meta(_StrictModel):
    model: Text100
    promptVersion: Text100  # noqa: N815
    processedAt: IsoDateTime  # noqa: N815
    durationMs: Annotated[int, Field(ge=0)]  # noqa: N815
    chunks: Annotated[int, Field(ge=1)]
    attempts: Annotated[int, Field(ge=1, le=2)]


class AnalysisResult(_StrictModel):
    document: DocumentInfo
    summary: Text2000
    keyPoints: Annotated[list[Text300], Field(min_length=3, max_length=7)]  # noqa: N815
    entities: Entities
    amounts: Annotated[list[Amount], Field(max_length=200)]
    dates: Annotated[list[DateEntry], Field(max_length=200)]
    keywords: Annotated[list[Text100], Field(max_length=30)]
    warnings: list[ResultWarning] = Field(default_factory=list)
    meta: Meta | None = None
