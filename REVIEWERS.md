# Tetra — external review

This repo is a sanitized snapshot of the **Tetra** agentic harness plus the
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

- `README.md` — what Tetra is and how the harness runs.
- `workflow/` — the workflow SOP, gates, and scripts (the core of the harness).
- `.framework/` — the reusable kernel (skills, hooks, rules, agents).
- `.claude/skills/` — the skill surface the harness exposes.
- `harness/` — task-packet + scorecard schemas and example lanes.
- `configs/` — model routing and runtime config.

## Notes

- This is a **sanitized** snapshot: internal project names, infra IDs, secrets, and
  local paths have been stripped. Example paths (`gpu-worker/`, `sample_handler.py`,
  an `agentos` target repo) are placeholders.
- No live credentials are present. `*_API_KEY` / `*_TOKEN` references are env-var
  placeholders only.

## Known packaging deviations — please don't file these

Three failures are artifacts of how this snapshot was packaged, not harness bugs.
They exist only in this repo, and they all trace back to the same root cause.

1. **`./ff5 doctor` — `framework_kernel_mounted` FAILs** with `.framework exists
   but is not a git repository`. Upstream, `.framework/` is mounted by
   `./ff5 sync-framework` as a git clone pinned by `framework.lock.json`. Here it is
   vendored in-tree as plain files so reviewers can read the kernel without a second
   checkout. The `frameworkCheck` logic in `workflow/scripts/ff5-runtime.mjs` is
   unmodified and correct — it is telling the truth about this snapshot.

2. **`node workflow/scripts/guardrail-canaries.mjs` — `dirty_tree_unrelated_rejected`
   FAILs** with `Cannot read properties of undefined (reading 'invalid_changed_files')`.
   Downstream of (1): `run-lane` refuses with `Doctor failed; refusing to run lane.`
   and returns a report with no `post_run` key, which the canary then dereferences.
   The other seven canaries pass. Reproduce the underlying cause with:

   ```
   node workflow/scripts/ff5-runtime.mjs run-lane focused-regression-test \
     --model ornith-1.0-9b-q6 --evidence-dir <dir> --target-repo <repo> \
     --task-packet <packet> --json
   ```

   The one thing here that *is* worth a note upstream: it surfaces as a TypeError
   rather than a clean assertion failure. Minor.

3. **Lanes cannot execute end-to-end.** They reference a target repo that isn't
   here. Task packets, lane definitions, and schemas are all intact and worth
   reviewing; only a live run is unavailable.

Everything else is byte-identical to the upstream harness. Findings about logic,
gates, validators, hooks, and scripts are real and wanted.

Static review is unaffected by all of the above — the code is what we want read.
