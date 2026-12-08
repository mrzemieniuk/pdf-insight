# Result fixtures

Shared contract tests for the result schema. Both `frontend/src/lib/schema.test.ts` (Zod) and `backend/tests/test_schema_contract.py` (Pydantic) read every file here:

- `valid/*.json` must pass validation.
- `invalid/*.json` must fail validation. Each file differs from `valid/full-contract-with-warnings.json` by exactly one defect, named in the file name.

Rules live in `docs/ARCHITECTURE.md` (section "Reguły schematu wyniku").

To add a case, drop a new file into `valid/` or `invalid/`. Both suites pick it up automatically. Change the schema in both languages in the same commit.
