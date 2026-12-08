---
name: verify
description: Run every lint, type check and test for frontend and backend. Use before reporting a stage or change as done.
---

Run the checks for each part that exists. Skip a part only if its directory has no `package.json` / `pyproject.toml` yet, and say so.

Frontend, from `frontend/`:
1. `npm run lint`
2. `npm run typecheck`
3. `npm test`
4. `npm run build`

Backend, from `backend/`:
1. `uv run ruff check .`
2. `uv run ruff format --check .`
3. `uv run mypy .`
4. `uv run pytest`

Then scan for anything that looks like a secret (API keys, tokens, private keys, `.env` content). Stop and report if found. Cover all three places, because `git diff` alone misses new untracked files and already committed changes:
1. `git diff HEAD` (staged and unstaged changes to tracked files)
2. `git ls-files --others --exclude-standard` (new untracked files: read each one)
3. `git diff main...HEAD` (commits on this branch)

Report a short table: check, result, and for failures the first relevant error lines. Do not fix anything inside this command; propose fixes after the report.
