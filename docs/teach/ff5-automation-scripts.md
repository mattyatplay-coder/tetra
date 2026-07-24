---
title: FF5 worktree setup and close-slice pre-flight scripts
type: teach
teach_type: recipe
status: verified
created: 2026-07-22
repo: /Users/you/Claude_Fable_5/FuguFable5
slice_or_task: S100-ff5-automation-scripts
task_type: workflow automation
audience_model: small-local
source_commit: 48db71a
sources:
  - docs/features/ff5-automation-scripts.md
  - .gsd/plans/S100-ff5-automation-scripts.md
  - workflow/scripts/worktree-setup.sh
  - workflow/scripts/close-slice.sh
  - workflow/scripts/ff5-managed-worktrees.mjs
validation:
  - bash -n workflow/scripts/worktree-setup.sh workflow/scripts/close-slice.sh
  - bash workflow/scripts/test-worktree-setup.sh
rollback: git revert 48db71a 8b1fb03; scripts are additive, only two SESSION_CHECKLIST lines edit existing content.
---

## What Was Built

Two bash scripts that mechanize the managed-worktree ritual and the closeout
pre-flight, plus a fixture smoke test. They remove per-slice rediscovery of
setup steps and catch the three historical close failures (prettier drift,
unmerged PR, incomplete governance stages) before `./ff5 worktrees close`.

## When To Use

- Right after `./ff5 worktrees create` for a agentos-development slice:
  run worktree-setup.sh.
- When a slice PR is merged and you are preparing Close: run close-slice.sh
  before asking the CEO for acceptance.

## When Not To Use

- Not for unmanaged checkouts or repos without the frontend/backend layout
  (script skips absent packages but the printed commands are agentos pins).
- close-slice.sh never replaces `./ff5 worktrees close` — it only pre-checks.
- Never run close-slice.sh to "fix" a worktree mid-build; prettier --write
  mutates files.

## Exact Steps

1. Setup, immediately after create:

   ```bash
   workflow/scripts/worktree-setup.sh \
     --source-repo /Users/you/agentos/agentos-development \
     --slice-id <slice-id>
   ```

   Read the output: `ok:` lines for both symlinks (or a `notice:` real-dir
   line), then copy-paste the printed dev/test commands. A `FAIL:` line means
   stop and fix — never hand-create the missing piece.

2. Pre-flight, after the PR is merged:

   ```bash
   workflow/scripts/close-slice.sh \
     --source-repo /Users/you/agentos/agentos-development \
     --slice-id <slice-id>
   ```

   Expected on success: `ok: prettier clean`, a `PR: <url> ... MERGED` line,
   `ok: governance stages 1-10 clear`, then the emitted
   `./ff5 worktrees close ...` command. Any `STOP:` line names the exact gate
   that failed; fix it and re-run.

3. Hand the emitted close command to the CEO for acceptance; run it only with
   a real `--user-acceptance` reference. Then run
   `./ff5 governance check --ledger <ledger>` (the step S85-B/S96 skipped).

## Validation

Run both commands in the frontmatter `validation:` list from the FF5 root;
both must PASS. The smoke test asserts symlink creation, idempotent re-run,
real-dir passthrough, wrong-target failure, and missing-worktree failure.

## Provenance

Built in slice S100 (plan `.gsd/plans/S100-ff5-automation-scripts.md`),
plan-reviewed PROCEED_MODIFIED and code-reviewed REQUEST_CHANGES with all six
findings fixed same session (`.ff5-evidence/S100/code-review.md` disposition
table). Ground truth for the ritual came from the live S99 worktree and
`ff5-managed-worktrees.mjs`, not from memory alone.

## Small-Model Task Packet

```json
{
  "schema_version": "1.0.0",
  "lane_id": "tiny-mechanical",
  "target_repo": "<FF5_ROOT>",
  "evidence_dir": "<EVIDENCE_DIR>",
  "task": {
    "summary": "Run the S100 worktree setup script for one slice and report its output.",
    "user_request": "Execute worktree-setup.sh with the supplied source repo and slice id; capture stdout to the required artifact.",
    "non_goals": ["Do not create, resume, close, or remove a worktree.", "Do not edit any script.", "Do not run close-slice.sh."]
  },
  "preconditions": ["A senior harness already ran ./ff5 worktrees create for the slice.", "Source repo and slice id are supplied verbatim."],
  "discovery_evidence": ["workflow/scripts/worktree-setup.sh", "docs/teach/ff5-automation-scripts.md"],
  "allowed_files": [],
  "forbidden_files": ["workflow/scripts", ".ff5-state", "ff5"],
  "validation_commands": [
    {"command": "bash workflow/scripts/test-worktree-setup.sh", "cwd": "<FF5_ROOT>", "required": true, "notes": "must print PASS test-worktree-setup"},
    {"command": "sh -lc 'grep -c \"ok:\" <EVIDENCE_DIR>/worktree-setup-output.txt'", "cwd": "<FF5_ROOT>", "required": true, "notes": "captured output must contain at least one ok: line"}
  ],
  "required_artifacts": ["worktree-setup-output.txt"],
  "success_criteria": ["Script exited 0.", "No files edited.", "Output artifact captured verbatim."],
  "repair_policy": {"max_repair_loops": 0, "stop_on_invented_path": true, "stop_on_forbidden_file_touch": true},
  "capability_tier": "tiny-mechanical",
  "required_model_tier": "small"
}
```
