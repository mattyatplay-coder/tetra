# Tetra — external review

This repo is a sanitized snapshot of the **FuguFable5** agentic harness plus the
**agentic-os-framework** kernel (vendored at `.framework/`), packaged for outside review.

## What we want from you (round 1)

**Bug-hunt sweeps + recommendations.** Read the harness and tell us what's broken,
brittle, or badly designed. Specifically:

- Correctness/logic bugs in the runtime scripts (`workflow/scripts/*.mjs`, `ff5` launcher, `.framework/scripts/*.sh`).
- Weak spots in the workflow gates, evidence validators, and orchestration logic.
- Design smells: over-engineering, footguns, unclear contracts, missing error handling.
- Anything that would bite when driving cloud models through the lanes.

File findings as GitHub issues (one per bug) or a single review doc — your call.

## Orientation

- `README.md` — what FuguFable5 is and how the harness runs.
- `workflow/` — the workflow SOP, gates, and scripts (the core of the harness).
- `.framework/` — the reusable kernel (skills, hooks, rules, agents).
- `.claude/skills/` — the skill surface the harness exposes.
- `harness/` — task-packet + scorecard schemas and example lanes.
- `configs/` — model routing and runtime config.

## Notes

- This is a **sanitized** snapshot: internal project names, infra IDs, secrets, and
  local paths have been stripped. Example paths (`gpu-worker/`, `sample_handler.py`,
  a `sample-app` target) are placeholders.
- No live credentials are present. `*_API_KEY` / `*_TOKEN` references are env-var
  placeholders only.
