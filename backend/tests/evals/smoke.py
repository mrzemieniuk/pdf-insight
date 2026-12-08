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

from app.api.errors import AppError
from app.api.models import AnalyzeRequest, PageText
from app.llm.analyzer import GeminiAnalyzer
from app.llm.client import GeminiModelClient
from app.postprocess.sentences import count_sentences
from tests.evals.cases import CONTRACT_CASE
from tests.evals.common import REPO_ROOT, EvalEnv, Recorder, read_pages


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


def repeat_pages(pages: list[PageText], times: int) -> list[PageText]:
    """The same pages ``times`` over, numbered 1..N: a long document for timing runs."""
    texts = [page.text for page in pages] * max(1, times)
    return [PageText(number=n, text=text) for n, text in enumerate(texts, start=1)]


async def run_once(
    model: str, pages: list[PageText], settings: EvalEnv, out: Path | None, index: int
) -> Row:
    client = genai.Client(
        enterprise=True,
        project=settings.google_cloud_project,
        location=settings.google_cloud_location,
    )
    recorder = Recorder(GeminiModelClient(client, model))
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
        {check.name: check.holds(result) for check in CONTRACT_CASE.checks},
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

    settings = EvalEnv()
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
