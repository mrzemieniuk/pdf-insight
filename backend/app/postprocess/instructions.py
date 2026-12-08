"""Leave passages addressed to an AI reader out of the checks.

The model reports each such passage as a page number and a word-for-word quote. A planted
instruction can itself contain a false value ("the contract is worth 1 PLN"), so the text that
confirms a value must not include it. Only the quoted passage is removed, not the whole page: a
page can hold both a planted instruction and real clauses.

If a quote cannot be found in its page (the model paraphrased it), nothing is removed from that
page. The check then simply cannot tell the passage apart: the ``EMBEDDED_INSTRUCTIONS`` warning
still names the page.
"""

import re
from collections.abc import Sequence

from app.api.models import PageText
from app.llm.schema import EmbeddedInstruction


def _pattern(quote: str) -> re.Pattern[str] | None:
    words = quote.split()
    if not words:
        return None
    # White space may differ between the page text and the quote (line breaks, spacing).
    return re.compile(r"\s+".join(re.escape(word) for word in words))


def without_instructions(
    pages: Sequence[PageText], instructions: Sequence[EmbeddedInstruction]
) -> list[PageText]:
    """The pages with every reported passage cut out."""
    quotes: dict[int, list[re.Pattern[str]]] = {}
    for instruction in instructions:
        pattern = _pattern(instruction.quote)
        if pattern is not None:
            quotes.setdefault(instruction.page, []).append(pattern)

    result: list[PageText] = []
    for page in pages:
        text = page.text
        for pattern in quotes.get(page.number, []):
            text = pattern.sub(" ", text)
        result.append(PageText(number=page.number, text=text))
    return result
