"""Find the dates written in a text, as ISO dates.

Reads ``12.03.2026``, ``2026-03-12``, ``2 marca 2026 r.`` and ``March 12, 2026``. Dots and dashes
mean day first; a date written with slashes (``03/04/2026``) can mean two things, so both are
accepted. Only complete dates (day, month, year)
count: a model date that is not written out in the text is reported, never silently kept.
"""

import re
from collections.abc import Sequence

from app.api.models import PageText
from app.schema import is_valid_iso_date

_POLISH_MONTHS = {
    "stycznia": 1,
    "lutego": 2,
    "marca": 3,
    "kwietnia": 4,
    "maja": 5,
    "czerwca": 6,
    "lipca": 7,
    "sierpnia": 8,
    "września": 9,
    "października": 10,
    "listopada": 11,
    "grudnia": 12,
}
_ENGLISH_MONTHS = {
    "january": 1,
    "february": 2,
    "march": 3,
    "april": 4,
    "may": 5,
    "june": 6,
    "july": 7,
    "august": 8,
    "september": 9,
    "october": 10,
    "november": 11,
    "december": 12,
}

_ISO = re.compile(r"(?<![0-9])([0-9]{4})-([0-9]{2})-([0-9]{2})(?![0-9])")
_NUMERIC = re.compile(r"(?<![0-9])([0-9]{1,2})([./-])([0-9]{1,2})\2([0-9]{4})(?![0-9])")
_POLISH = re.compile(
    r"(?<![0-9])([0-9]{1,2})\s+(" + "|".join(_POLISH_MONTHS) + r")\s+([0-9]{4})(?![0-9])",
    re.IGNORECASE,
)
_ENGLISH_DAY_FIRST = re.compile(
    r"(?<![0-9])([0-9]{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(" + "|".join(_ENGLISH_MONTHS) + r")"
    r",?\s+([0-9]{4})(?![0-9])",
    re.IGNORECASE,
)
_ENGLISH_MONTH_FIRST = re.compile(
    r"(" + "|".join(_ENGLISH_MONTHS) + r")\s+([0-9]{1,2})(?:st|nd|rd|th)?,?\s+([0-9]{4})(?![0-9])",
    re.IGNORECASE,
)


def _iso(year: int, month: int, day: int) -> str | None:
    value = f"{year:04d}-{month:02d}-{day:02d}"
    return value if is_valid_iso_date(value) else None


def dates_in(text: str) -> set[str]:
    found: set[str | None] = set()
    for match in _ISO.finditer(text):
        found.add(_iso(int(match[1]), int(match[2]), int(match[3])))
    for match in _NUMERIC.finditer(text):
        first, second, year = int(match[1]), int(match[3]), int(match[4])
        found.add(_iso(year, second, first))  # day.month.year
        if match[2] == "/":
            found.add(_iso(year, first, second))  # month/day/year is only read for slashes
    for match in _POLISH.finditer(text):
        found.add(_iso(int(match[3]), _POLISH_MONTHS[match[2].lower()], int(match[1])))
    for match in _ENGLISH_DAY_FIRST.finditer(text):
        found.add(_iso(int(match[3]), _ENGLISH_MONTHS[match[2].lower()], int(match[1])))
    for match in _ENGLISH_MONTH_FIRST.finditer(text):
        found.add(_iso(int(match[3]), _ENGLISH_MONTHS[match[1].lower()], int(match[2])))
    found.discard(None)
    return {value for value in found if value is not None}


def date_pages(pages: Sequence[PageText], iso_date: str) -> list[int]:
    return [page.number for page in pages if iso_date in dates_in(page.text)]
