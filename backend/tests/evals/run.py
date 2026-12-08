"""Eval run against the real model: every case several times, pass rate per check.

Not part of pytest and not run in CI (it costs money and the model is not deterministic). Usage,
from ``backend/``::

    uv run python -m tests.evals.run --runs 5
    uv run python -m tests.evals.run --cases invoice-en,offer-pl --runs 3
    uv run python -m tests.evals.run --contract /path/to/Test_PDF_pages.txt --runs 5

Without ``--contract`` only the synthetic documents of ``fixtures/evals`` run. The confidential
test document is given as a text file with the pages separated by a form feed (``pdftotext``) and
stays outside the repository.

The output is metadata only: counts, times, warning codes and check names. It never prints
document text or the model's text. ``--out DIR`` also saves each full result as JSON; the
directory must be outside the repository.

Credentials: Application Default Credentials; project and location from the environment or
``backend/.env``.
"""

import argparse
import asyncio
import json
import statistics
import sys
import time
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from google import genai

from app import prompts
from app.api.errors import AppError
from app.api.models import AnalyzeRequest, PageText
from app.llm import analyzer as analyzer_module
from app.llm.analyzer import GeminiAnalyzer
from app.llm.client import GeminiModelClient
from tests.evals.cases import ALL_CASES, CONTRACT_CASE, Case, failed_checks
from tests.evals.common import REPO_ROOT, EvalEnv, read_pages


@dataclass(frozen=True)
class RunRecord:
    """One call of the analyzer on one case. ``failed`` is all checks when the call failed."""

    status: str  # "ok" or the error code
    seconds: float
    attempts: int | None
    failed: tuple[str, ...]


def pass_counts(case: Case, records: Sequence[RunRecord]) -> dict[str, int]:
    """For every check of the case: in how many runs it held."""
    return {
        check.name: sum(1 for record in records if check.name not in record.failed)
        for check in case.checks
    }


def format_report(case: Case, records: Sequence[RunRecord]) -> list[str]:
    runs = len(records)
    ok = [record for record in records if record.status == "ok"]
    times = [record.seconds for record in records]
    retried = sum(1 for record in ok if (record.attempts or 1) > 1)
    lines = [
        f"== {case.id} ({runs} runs): {case.description}",
        f"   ok={len(ok)} errors={runs - len(ok)} "
        f"time median={statistics.median(times):.1f}s max={max(times):.1f}s retried={retried}",
    ]
    errors = sorted({record.status for record in records if record.status != "ok"})
    if errors:
        lines.append(f"   error codes: {', '.join(errors)}")
    for name, count in pass_counts(case, records).items():
        marker = "" if count == runs else "   <-- not always"
        lines.append(f"   {count}/{runs}  {name}{marker}")
    return lines


def overall(cases_records: Sequence[tuple[Case, Sequence[RunRecord]]]) -> str:
    passed = total = 0
    for case, records in cases_records:
        for count in pass_counts(case, records).values():
            passed += count
            total += len(records)
    share = 100 * passed / total if total else 0.0
    return f"all checks in all runs: {passed}/{total} ({share:.1f}%)"


async def run_case(
    analyzer: GeminiAnalyzer,
    case: Case,
    pages: list[PageText],
    runs: int,
    out: Path | None,
) -> list[RunRecord]:
    records: list[RunRecord] = []
    for index in range(1, runs + 1):
        started = time.monotonic()
        try:
            result = await analyzer.analyze(AnalyzeRequest(fileName=f"{case.id}.pdf", pages=pages))
        except AppError as error:
            all_checks = tuple(check.name for check in case.checks)
            records.append(
                RunRecord(error.code.value, time.monotonic() - started, None, all_checks)
            )
            continue
        seconds = time.monotonic() - started
        if out is not None:
            payload = result.model_dump(mode="json", exclude_unset=True)
            text = json.dumps(payload, ensure_ascii=False, indent=2)
            (out / f"{case.id}-{index}.json").write_text(text, "utf-8")
        attempts = result.meta.attempts if result.meta else None
        records.append(RunRecord("ok", seconds, attempts, tuple(failed_checks(case, result))))
    return records


def _use_prompt_version(version: str) -> None:
    """Point the backend at another prompt file for this run, to compare versions."""
    if not (Path(prompts.__file__).with_name(f"{version}.md")).is_file():
        raise SystemExit(f"No prompt file {version}.md in app/prompts")
    vars(prompts)["PROMPT_VERSION"] = version
    vars(analyzer_module)["PROMPT_VERSION"] = version  # the analyzer copies it into `meta`


def write(line: str = "") -> None:
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


async def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Eval run against the real model.")
    parser.add_argument("--runs", type=int, default=5)
    parser.add_argument("--model", default=None, help="model id (default: GEMINI_MODEL or flash)")
    parser.add_argument(
        "--prompt-version",
        default=None,
        help="prompt file to use, e.g. analyze_v1 (default: the version the backend uses)",
    )
    parser.add_argument("--cases", default=None, help="comma-separated case ids (default: all)")
    parser.add_argument("--contract", type=Path, default=None, help="pages file of the test PDF")
    parser.add_argument("--out", type=Path, default=None)
    args = parser.parse_args(argv)

    out: Path | None = None
    if args.out is not None:
        out = args.out.resolve()
        if out == REPO_ROOT or REPO_ROOT in out.parents:
            write("Refusing to write results inside the repository (confidential document).")
            return 2
        out.mkdir(parents=True, exist_ok=True)

    wanted = None if args.cases is None else {name.strip() for name in args.cases.split(",")}
    known = {case.id for case in ALL_CASES}
    if wanted is not None and not wanted <= known:
        write(
            f"Unknown case: {', '.join(sorted(wanted - known))}. Known: {', '.join(sorted(known))}"
        )
        return 2
    selected = [case for case in ALL_CASES if wanted is None or case.id in wanted]
    if CONTRACT_CASE in selected and args.contract is None:
        selected.remove(CONTRACT_CASE)
        if wanted is not None:
            write("test-contract needs --contract PAGES_FILE.")
            return 2

    if args.prompt_version is not None:
        _use_prompt_version(args.prompt_version)
    env = EvalEnv()
    model = args.model or "gemini-3.5-flash"
    client = genai.Client(
        enterprise=True, project=env.google_cloud_project, location=env.google_cloud_location
    )
    analyzer = GeminiAnalyzer(GeminiModelClient(client, model), model)

    write(f"model={model} prompt={prompts.PROMPT_VERSION} runs={args.runs} cases={len(selected)}")
    collected: list[tuple[Case, list[RunRecord]]] = []
    for case in selected:
        source = args.contract if case.source is None else case.source
        if source is None:
            continue
        records = await run_case(analyzer, case, read_pages(source), args.runs, out)
        collected.append((case, records))
        for line in format_report(case, records):
            write(line)
    write()
    write(overall(collected))
    perfect = all(
        count == len(records)
        for case, records in collected
        for count in pass_counts(case, records).values()
    )
    return 0 if perfect else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
