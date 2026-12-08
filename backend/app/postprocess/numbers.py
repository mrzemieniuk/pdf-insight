"""Find the numbers of a text and check money amounts against them.

Polish and English number formats are both read: ``184 500,00``, ``184.500,00``, ``184,500.00``,
``2 150``. When a separator could be a thousands mark or a decimal mark (``1.250``), both readings
are accepted. The check is deliberately lenient about layout and strict about the value.
"""

import re
from collections.abc import Sequence
from decimal import Decimal, InvalidOperation

from app.api.models import PageText

_NUMBER = re.compile(
    r"(?<![0-9A-Za-z])[0-9]{1,3}(?:[ \u00a0\u202f\n.,][0-9]{3})+(?:[.,][0-9]+)?(?![0-9])"
    r"|(?<![0-9A-Za-z])[0-9]+(?:[.,][0-9]+)?"
)
# Thousands may be grouped with a space, a no-break space, a narrow no-break space or, when the
# text extraction broke the line inside the number, a newline.
_SPACES = re.compile(r"[ \u00a0\u202f\n]")
_TOLERANCE = Decimal("0.005")

# Markers that show a currency on a page. Only these currencies are checked.
CURRENCY_MARKERS: dict[str, tuple[str, ...]] = {
    "PLN": ("pln", "zł", "zl", "złot"),
    "EUR": ("eur", "€", "euro"),
    "USD": ("usd", "$", "dolar"),
    "GBP": ("gbp", "£", "funt"),
    "CHF": ("chf", "frank"),
    "CZK": ("czk", "koron"),
}


def _decimals(token: str) -> set[Decimal]:
    """Every value a numeric token can stand for."""
    cleaned = _SPACES.sub("", token)
    commas, dots = cleaned.count(","), cleaned.count(".")
    readings: list[str] = []
    if commas and dots:
        # The last separator is the decimal mark, the other one groups thousands.
        if cleaned.rfind(",") > cleaned.rfind("."):
            readings.append(cleaned.replace(".", "").replace(",", "."))
        else:
            readings.append(cleaned.replace(",", ""))
    elif commas or dots:
        mark = "," if commas else "."
        count = commas or dots
        tail = cleaned.rsplit(mark, 1)[1]
        if count == 1:
            readings.append(cleaned.replace(mark, "."))
        if count > 1 or len(tail) == 3:
            readings.append(cleaned.replace(mark, ""))
    else:
        readings.append(cleaned)

    values: set[Decimal] = set()
    for reading in readings:
        try:
            values.add(Decimal(reading))
        except InvalidOperation:
            continue
    return values


def page_has_amount(text: str, value: float) -> bool:
    target = Decimal(repr(value))
    for match in _NUMBER.finditer(text):
        if any(abs(candidate - target) <= _TOLERANCE for candidate in _decimals(match.group())):
            return True
    return False


def page_has_currency(text: str, currency: str) -> bool:
    markers = CURRENCY_MARKERS.get(currency)
    if markers is None:
        return True  # an unknown currency cannot be checked, so it is not flagged
    lowered = text.lower()
    return any(marker in lowered for marker in markers)


def amount_pages(pages: Sequence[PageText], value: float, currency: str) -> list[int]:
    """Pages where the value appears and the currency is shown on the same page."""
    return [
        page.number
        for page in pages
        if page_has_amount(page.text, value) and page_has_currency(page.text, currency)
    ]


def format_amount(value: float) -> str:
    """A plain decimal without exponent, for warning details."""
    text = format(Decimal(repr(value)).normalize(), "f")
    return text
