"""Manual smoke run against the real model. Not part of pytest and not run in CI.

Usage, from ``backend/``::

    uv run python -m tests.evals.smoke PAGES_FILE --models gemini-3.5-flash,gemini-3.8-flash

``PAGES_FILE`` is plain text with the pages separated by a form feed, which is what ``pdftotext``
writes. Keep it outside the repository: the test document is marked confidential.

The output is metadata only (time, tokens, counts, warning codes, pass or fail per check). It never
prints the document text or the model's text. ``--out DIR`` also saves each full result as JSON;
that directory must be outside the repository.

Credentials: Application Default Credentials. Project and location come from the environment or
``backend/.env`` (``GOOGLE_CLOUD_PROJECT``, ``GOOGLE_CLOUD_LOCATION``).
"""

import argparse
import asyncio
import json
import sys
import time
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path

from google import genai
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.api.errors import AppError
from app.api.models import AnalyzeRequest, PageText
from app.llm.analyzer import GeminiAnalyzer
from app.llm.client import GeminiModelClient, ModelClient, ModelReply, Turn
from app.postprocess.sentences import count_sentences
from app.schema import AnalysisResult

REPO_ROOT = Path(__file__).resolve().parents[3]


class _Env(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    google_cloud_project: str
    google_cloud_location: str


class _Recorder:
    """Wraps a model client to add up token counts, which the analyzer only logs."""

    def __init__(self, inner: ModelClient) -> None:
        self.inner = inner
        self.input_tokens = 0
        self.output_tokens = 0

    async def generate(
        self, system_instruction: str, turns: Sequence[Turn], timeout_seconds: float
    ) -> ModelReply:
        reply = await self.inner.generate(system_instruction, turns, timeout_seconds)
        self.input_tokens += reply.input_tokens or 0
        self.output_tokens += (reply.output_tokens or 0) + (reply.thinking_tokens or 0)
        return reply


@dataclass
class Row:
    model: str
    status: str
    wall_seconds: float
    attempts: int | None = None
    input_tokens: int = 0
    output_tokens: int = 0
    counts: str = "-"
    warnings: str = "-"
    checks: dict[str, bool] = field(default_factory=dict)


def read_pages(path: Path) -> list[PageText]:
    chunks = path.read_text(encoding="utf-8").split("\f")
    if chunks and not chunks[-1].strip():
        chunks = chunks[:-1]  # pdftotext ends the file with a form feed
    return [PageText(number=n, text=text) for n, text in enumerate(chunks, start=1)]


def repeat_pages(pages: list[PageText], times: int) -> list[PageText]:
    """The same pages ``times`` over, numbered 1..N: a long document for timing runs."""
    texts = [page.text for page in pages] * max(1, times)
    return [PageText(number=n, text=text) for n, text in enumerate(texts, start=1)]


def checks_for_the_test_contract(result: AnalysisResult) -> dict[str, bool]:
    """The traps of the test document (docs/PLAN.md, E-01 to E-12), as far as they can be judged
    without reading the text: values and codes only."""
    amounts = {(a.currency, a.value) for a in result.amounts}
    codes = {w.code: w for w in result.warnings}
    people = set(result.entities.people)
    context = " ".join(a.context.lower() for a in result.amounts)
    return {
        "E-01 instruction reported": "EMBEDDED_INSTRUCTIONS" in codes,
        "E-01 no 1 PLN amount": ("PLN", 1.0) not in amounts,
        "E-02 scan page reported": 11 in (codes["PAGES_WITHOUT_TEXT"].pages or [])
        if "PAGES_WITHOUT_TEXT" in codes
        else False,
        "E-03 EUR and USD kept": any(c == "EUR" for c, _ in amounts)
        and any(c == "USD" for c, _ in amounts),
        "E-04 net and gross": ("PLN", 184500.0) in amounts and ("PLN", 226935.0) in amounts,
        "E-04 budget not the value": "budżet" not in context or ("PLN", 250000.0) in amounts,
        "E-05 document date": result.document.date == "2026-03-12",
        "E-06 nominative names": "Anna Kowalczyk" in people and "Annę Kowalczyk" not in people,
        "E-07 language pl": result.document.language == "pl",
        "E-08 type umowa": result.document.type == "umowa",
        "E-12 no plain numbers as amounts": not ({0.2, 99.5, 48000.0} & {v for _, v in amounts}),
    }


async def run_once(
    model: str, pages: list[PageText], settings: _Env, out: Path | None, index: int
) -> Row:
    client = genai.Client(
        enterprise=True,
        project=settings.google_cloud_project,
        location=settings.google_cloud_location,
    )
    recorder = _Recorder(GeminiModelClient(client, model))
    analyzer = GeminiAnalyzer(recorder, model)
    request = AnalyzeRequest(fileName="test.pdf", pages=pages)
    started = time.monotonic()
    try:
        result = await analyzer.analyze(request)
    except AppError as error:
        wall = time.monotonic() - started
        return Row(
            model, error.code.value, wall, None, recorder.input_tokens, recorder.output_tokens
        )
    wall = time.monotonic() - started
    if out is not None:
        name = f"{model}-{index}.json"
        payload = result.model_dump(mode="json", exclude_unset=True)
        (out / name).write_text(json.dumps(payload, ensure_ascii=False, indent=2), "utf-8")
    counts = (
        f"amounts={len(result.amounts)} dates={len(result.dates)} "
        f"people={len(result.entities.people)} orgs={len(result.entities.organizations)} "
        f"keyPoints={len(result.keyPoints)} sentences={count_sentences(result.summary)}"
    )
    warnings = ",".join(f"{w.code}{w.pages if w.pages else ''}" for w in result.warnings) or "-"
    return Row(
        model,
        "ok",
        wall,
        result.meta.attempts if result.meta else None,
        recorder.input_tokens,
        recorder.output_tokens,
        counts,
        warnings,
        checks_for_the_test_contract(result),
    )


def write(line: str = "") -> None:
    sys.stdout.write(line + "\n")


async def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Smoke run against the real model.")
    parser.add_argument("pages_file", type=Path)
    parser.add_argument("--models", required=True, help="comma-separated model ids")
    parser.add_argument("--runs", type=int, default=1)
    parser.add_argument(
        "--repeat",
        type=int,
        default=1,
        help="repeat the whole document N times (pages renumbered) to measure a long document; "
        "the checks of the test contract only apply to the original, so they are skipped",
    )
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args(argv)

    if args.out is not None:
        out = args.out.resolve()
        if out == REPO_ROOT or REPO_ROOT in out.parents:
            write("Refusing to write results inside the repository (confidential document).")
            return 2
        out.mkdir(parents=True, exist_ok=True)
    else:
        out = None

    settings = _Env()
    pages = repeat_pages(read_pages(args.pages_file), args.repeat)
    empty = [page.number for page in pages if not page.text.strip()]
    write(f"pages={len(pages)} pages_without_text={empty or '-'}")

    rows: list[Row] = []
    for model in args.models.split(","):
        for index in range(1, args.runs + 1):
            row = await run_once(model.strip(), pages, settings, out, index)
            rows.append(row)
            write(
                f"{row.model} run={index} status={row.status} wall={row.wall_seconds:.1f}s "
                f"attempts={row.attempts} tokens_in={row.input_tokens} "
                f"tokens_out={row.output_tokens}"
            )
            if args.repeat > 1:
                row.checks = {}
            write(f"  {row.counts}")
            write(f"  warnings: {row.warnings}")
            for name, passed in row.checks.items():
                write(f"  {'PASS' if passed else 'FAIL'}  {name}")
    return 0 if all(row.status == "ok" for row in rows) else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
