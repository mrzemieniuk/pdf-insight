"""Deterministic checks after the model.

Values from the model are compared with the document text. A mismatch becomes a warning; no value
is ever rewritten or dropped silently (docs/ARCHITECTURE.md, "Post-processing").
"""

from collections.abc import Sequence

from app.api.models import PageText
from app.llm.schema import ModelOutput
from app.postprocess.dates import date_pages
from app.postprocess.instructions import without_instructions
from app.postprocess.numbers import amount_pages, format_amount
from app.postprocess.sentences import count_sentences
from app.schema import ResultWarning

MIN_SENTENCES = 3
MAX_SENTENCES = 5


def build_warnings(pages: Sequence[PageText], output: ModelOutput) -> list[ResultWarning]:
    warnings: list[ResultWarning] = []
    page_count = len(pages)

    empty = [page.number for page in pages if not page.text.strip()]
    if empty:
        warnings.append(ResultWarning(code="PAGES_WITHOUT_TEXT", pages=empty))

    recognised = [page.number for page in pages if page.ocr and page.text.strip()]
    if recognised:
        warnings.append(ResultWarning(code="OCR_USED", pages=recognised))

    reported = sorted(
        {item.page for item in output.embeddedInstructions if 1 <= item.page <= page_count}
    )
    if reported:
        warnings.append(ResultWarning(code="EMBEDDED_INSTRUCTIONS", pages=reported))

    # What confirms a value is the text without the passages addressed to an AI reader: the
    # instruction itself may contain a false value ("the value is 1 PLN"). A value found only
    # inside such a passage is reported with that page; a value found nowhere has no pages.
    trusted = without_instructions(pages, output.embeddedInstructions)

    for amount in output.amounts:
        if amount_pages(trusted, amount.value, amount.currency):
            continue
        only_on = amount_pages(pages, amount.value, amount.currency)
        detail = f"{format_amount(amount.value)} {amount.currency}"
        warnings.append(
            ResultWarning(code="UNVERIFIED_AMOUNT", detail=detail, pages=only_on or None)
        )

    claimed = [entry.date for entry in output.dates]
    if output.document.date is not None:
        claimed.append(output.document.date)
    for iso_date in dict.fromkeys(claimed):  # unique, in order
        if date_pages(trusted, iso_date):
            continue
        only_on = date_pages(pages, iso_date)
        warnings.append(
            ResultWarning(code="UNVERIFIED_DATE", detail=iso_date, pages=only_on or None)
        )

    sentences = count_sentences(output.summary)
    if not MIN_SENTENCES <= sentences <= MAX_SENTENCES:
        warnings.append(ResultWarning(code="SUMMARY_LENGTH", detail=f"{sentences} sentences"))

    return warnings
