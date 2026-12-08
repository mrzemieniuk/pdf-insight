---
name: close-stage
description: Close the current stage — update plan and AI log, commit, push the stage branch and open a PR for review.
disable-model-invocation: true
---

Use when the stage work is done and the developer asked to close it.

1. Run `/verify`. If anything fails, stop.
2. In `docs/PLAN.md`, set the stage status and note anything that moved to a later stage.
3. In `AI_LOG.md`, add the stage entry: what was done, decisions, and every place where the AI was wrong and how it was caught. Add to the "Key prompts" list only if a prompt changed the direction of the work.
4. Propose a split into logical commits (Conventional Commits, English, `Co-Authored-By: Claude <noreply@anthropic.com>` trailer). Show the list with files and wait for approval.
5. After approval, create the commits on the stage branch.
6. Push the stage branch (`stage/*` only, never `main`, never force) and open a PR against `main`: goal, changes, how it was verified, what is left for later, links to the relevant ADRs and plan section.
7. Report the PR link. Do not merge; the developer reviews and merges on GitHub.

For review comments on an open PR: fix each in a new commit, push, and reply in the comment thread with what changed.
