"""Count the sentences of a summary.

A heuristic, which is why a wrong count is only a warning. A full stop ends a sentence when white
space and then a capital letter, a digit or an opening quote follow (an opening bracket does not
start a sentence: ``sp. z o.o. (Zamawiający)`` continues), unless the word before it is
an abbreviation (``sp.``, ``nr``) or a single initial (``A. Kowalczyk``). Legal forms such as
``S.A.`` are not abbreviations here: they usually end a sentence before a capital letter.
"""

import re

_BOUNDARY = re.compile(r"([.!?…]+)(?=\s+[\"'„“]*[A-ZĄĆĘŁŃÓŚŹŻ0-9])")
_ABBREVIATIONS = {
    "sp", "nr", "ul", "al", "pl", "os", "ok", "tj", "np",
    "itd", "itp", "tzw", "m.in", "dr", "mgr", "inż", "prof", "ww", "wg", "zob", "tys", "mln",
    "mld", "godz", "min", "max", "tel", "art", "ust", "pkt", "lit", "poz", "str", "zał", "ang",
    "łac", "dot", "św", "ur", "ks", "e.g", "i.e", "etc", "vs", "mr", "mrs", "ms", "inc", "ltd",
    "co", "no", "approx", "cf",
}  # fmt: skip
_LAST_WORD = re.compile(r"(\S+)$")


def _is_abbreviation(before: str) -> bool:
    match = _LAST_WORD.search(before)
    if match is None:
        return False
    word = match.group(1).strip("\"'„“()[]")
    if len(word) == 1 and word.isalpha() and word.isupper():
        return True  # an initial such as "A."
    return word.lower() in _ABBREVIATIONS


def count_sentences(text: str) -> int:
    text = " ".join(text.split())
    if not any(char.isalnum() for char in text):
        return 0
    count = 1
    for match in _BOUNDARY.finditer(text):
        if match.group(1) == "." and _is_abbreviation(text[: match.start()]):
            continue
        count += 1
    return count
