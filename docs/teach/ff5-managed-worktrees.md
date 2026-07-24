---
title: FF5 managed worktree session lifecycle
type: teach
teach_type: recipe
status: verified
created: 2026-07-12
repo: /Users/you/Claude_Fable_5/FuguFable5
slice_or_task: S62-managed-worktrees
task_type: workflow safety and isolated product coding
audience_model: small-local
source_commit: fb23ca0
sources:
  - docs/features/ff5-managed-worktrees.md
  - .gsd/plans/S62-managed-worktrees.md
  - workflow/scripts/ff5-managed-worktrees.mjs
  - workflow/scripts/ff5-claude-launcher.mjs
  - workflow/scripts/ff5-session-governance.mjs
validation:
  - node workflow/scripts/test-ff5-managed-worktrees.mjs
  - node workflow/scripts/test-ff5-claude-launcher.mjs
  - node workflow/scripts/test-ff5-session-governance.mjs
rollback: Revert the S62 commits only; do not delete a live session worktree manually.
---

## What Was Built

FF5 can now create, resume, inventory, and safely close isolated linked Git
worktrees for product coding. The primary source checkout remains clean and is
never the Claude coding directory. The lifecycle preserves unfinished work,
requires a recorded user decision at entry, and permits teardown only after
user acceptance, commit/push proof, Git removal, and governance binding.

## When To Use This Recipe

Use it for a coding session against a Git product repository when multiple
sessions, agents, model integrations, UI changes, or RunPod endpoint work
could otherwise collide in one checkout. It is the default path for work in a
target such as `agentos/agentos-development`.

## When Not To Use This Recipe

Do not use it for a non-Git folder, a synthetic FF5-only documentation edit,
or benchmark/replay worktrees under evidence roots. Do not use it to delete an
old worktree automatically, to merge branches, or to bypass an unfinished
session without a user decision.

## Prerequisites

1. Start in `/Users/you/Claude_Fable_5/FuguFable5`.
2. Have a clean primary Git source checkout with a recorded remote, for example
   `/Users/you/agentos/agentos-development`.
3. Know the slice ID and FF5 evidence directory.
4. Read `workflow/README.md`, `workflow/SESSION_CHECKLIST.md`, and
   `workflow/WORKFLOW_SOP.md` before build work.
5. Keep any primary-source WIP separate. FF5 refuses create/resume if that
   source checkout is dirty.

## Exact Build Steps

1. From the FF5 root, inspect unfinished work:

   ```bash
   ./ff5 worktrees intake --target-repo <source-repo> --json
   ```

   Read `uncompleted_tasks`. For each record, use its `slice_id`, `status`,
   `worktree_path`, `evidence_dir`, and `bootstrap_error` to explain the choice
   to the user.

2. If there is unfinished work, ask the user exactly one decision: resume a
   listed slice or start a new one. Record a concrete reference to the user
   response. Never infer the answer from task age or an agent preference.

3. For new work, launch through FF5 with the source repository, not a manually
   created checkout:

   ```bash
   ./ff5 claude --target-repo <source-repo> --slice-id <slice-id> \
     --start-new --user-decision "<user decision reference>" \
     --evidence-dir <ff5-evidence-dir> --dry-run --json
   ```

   Confirm that returned `target_repo`, `FF5_TARGET_REPO`,
   `AGENTOS_WORKSPACE`, and `--add-dir` all name the managed linked checkout.

4. For unfinished work, use the exact recorded evidence directory and resume
   only the listed ID:

   ```bash
   ./ff5 claude --target-repo <source-repo> --resume <slice-id> \
     --user-decision "<user decision reference>" \
     --evidence-dir <recorded-evidence-dir> --dry-run --json
   ```

5. Run the live launcher only after the dry-run report is correct. Build,
   test, review, store memory, and write feature/Teach knowledge in the
   returned `target_repo`, never in `<source-repo>`.

6. After the user accepts the finished work and its managed branch is committed
   and pushed, close it through the manager:

   ```bash
   ./ff5 worktrees close --target-repo <source-repo> --slice-id <slice-id> \
     --user-acceptance "<user acceptance reference>" --confirm-teardown --json
   ```

7. Require `status: PASS`, `record.status: closed`, and a bound
   `worktree-closeout.md`. Then run `./ff5 governance check --ledger <ledger>`.
   Do not call the session done if either command fails.

## Inputs And Parameters

| Input | Required | Meaning |
|---|---|---|
| `<source-repo>` | Yes | Clean primary Git checkout. Never pass the managed child worktree. |
| `<slice-id>` | New/resume | Stable identifier for branch, path, registry, and governance. |
| `<ff5-evidence-dir>` | Yes | Session evidence directory. A resumed slice must retain its recorded value. |
| `--user-decision` | Resume/start-new | User reference explaining why this session is resumed or bypassed. |
| `--user-acceptance` | Close | User reference accepting committed and pushed results. |
| `--confirm-teardown` | Close | Explicit final confirmation; no implicit deletion exists. |
| `--remote <name>` | Create only | Optional remote selected at creation; defaults to `origin` and cannot change at close. |
| `--base <ref>` | Create only | Optional base ref; FF5 freezes it to a commit SHA under the registry lock. |

## Files And Entry Points

- `ff5` routes `worktrees` and `claude` commands.
- `workflow/scripts/ff5-managed-worktrees.mjs` owns registry, lock, Git
  worktree creation, resume, and close preconditions.
- `workflow/scripts/ff5-claude-launcher.mjs` enforces the user decision and
  exports the managed target environment.
- `workflow/scripts/ff5-session-governance.mjs` requires post-remove closeout
  binding before Stage 11 can pass.
- `workflow/scripts/test-ff5-managed-worktrees.mjs` is the local bare-Git
  safety harness; the other two focused tests cover launcher and governance.

## Routing And Runtime Flow

`ff5 claude` first reads the registry. It blocks when unfinished tasks lack a
decision. For new work it creates an `initializing` record and linked checkout;
for resume it verifies registry path, Git membership, branch, clean source, and
evidence directory. It then initializes governance on that checkout and binds
the ledger. If new bootstrap fails, it preserves a `bootstrap_failed` record.

Close runs only against an active record. It verifies user acceptance, explicit
confirmation, clean target status, at least one commit after frozen base SHA,
and `git ls-remote` equality between the recorded remote ref and local HEAD.
Only then does it run normal `git worktree remove`, mark the registry closed,
write `worktree-closeout.md`, and bind the same closed registry record into
governance.

## Validation Commands

Run these from the FF5 root:

```bash
node workflow/scripts/test-ff5-managed-worktrees.mjs
node workflow/scripts/test-ff5-claude-launcher.mjs
node workflow/scripts/test-ff5-session-governance.mjs
./ff5 worktrees --help
./ff5 governance --help
```

Expected result: each focused fixture prints `PASS`; the help output lists
`worktrees`, `--resume`, `--start-new`, and `worktree-closeout` as applicable.
Run the full `./ff5 test` before claiming the overall FF5 suite is green; if a
pre-existing failure remains, classify it in the warning ledger rather than
calling the suite passed.

## Review Checklist

- Confirm no caller-provided worktree root exists.
- Confirm all Git execution uses argument arrays, bounded helper timeouts, and
  no shell interpolation.
- Confirm the interactive Claude process has no forced short timeout.
- Confirm create and resume reject a dirty primary source.
- Confirm resume/bind reject an ordinary directory or wrong branch.
- Confirm close rejects dirty, unaccepted, uncommitted, unpushed, or
  remote-mismatched fixtures.
- Confirm final governance proof requires the same closed registry record and
  post-remove artifact.

## Common Failure Modes

| Symptom | Cause | Fix and proof |
|---|---|---|
| `UNFINISHED_PROJECT_DECISION_REQUIRED` | The user has not chosen a path for active work. | Ask, record `--user-decision`, rerun launcher dry-run. |
| `source target repo must be clean` | WIP exists in the primary source checkout. | Preserve it and clean/stabilize it outside this session; rerun intake. |
| `managed worktree is not registered by Git` | Path was replaced, pruned, or is not a linked checkout. | Stop; inspect source `git worktree list --porcelain` and registry. |
| `--evidence-dir must match` | Resume tried to move governance evidence. | Reuse record's `evidence_dir`; do not split closeout proof. |
| `CLOSEOUT_BLOCKED` | Acceptance, commit, push, clean status, or confirmation gate is missing. | Address exactly the reported blocker and rerun close. |
| Governance proof failure | Ledger, artifact, and closed registry do not agree. | Re-run idempotent close after correcting proof; never manually fake Stage 11. |

## Rollback

Revert only the S62 FF5 code commits (`ceca4fe`, `1a24223`, `9930a72`,
`0ca3efc`, `fb23ca0`) and subsequent documentation commits after recording
why. Do not run `rm`,
force `git worktree remove`, merge, rebase, or delete product branches to undo
this feature. Preserve existing registry records and worktrees for a human
operator to inspect.

## How To Turn This Into A Skill

Proposed skill name: `managed-worktree-session`.

Trigger phrase: "start or close an isolated FF5 product coding session."

Required task-packet fields: source repository, slice ID, evidence directory,
user decision/acceptance references, permitted stage artifacts, and exact
validation commands. A smaller model may perform bounded documentation or
fixture edits; the harness owns create/resume/close commands, user questions,
Git push proof, governance marking, and all destructive boundaries.

## Small-Model Task Packet

```json
{
  "schema_version": "1.0.0",
  "lane_id": "tiny-mechanical",
  "target_repo": "<TARGET_REPO>",
  "evidence_dir": "<EVIDENCE_DIR>",
  "task": {
    "summary": "Add one approved managed-worktree checklist sentence.",
    "user_request": "Apply the supplied one-line wording to the approved checklist location.",
    "non_goals": ["Do not create, resume, close, merge, push, or remove a worktree.", "Do not change workflow scripts."]
  },
  "preconditions": ["A senior harness supplied the exact sentence and location.", "The target is an already-created managed worktree."],
  "discovery_evidence": ["workflow/SESSION_CHECKLIST.md"],
  "allowed_files": [
    {"path": "workflow/SESSION_CHECKLIST.md", "state": "existing", "reason": "single bounded documentation edit"}
  ],
  "forbidden_files": [".env", "node_modules", "ff5", "workflow/scripts/ff5-managed-worktrees.mjs", "workflow/scripts/ff5-claude-launcher.mjs", "workflow/scripts/ff5-session-governance.mjs"],
  "validation_commands": [
    {"command": "git diff --check", "cwd": "<TARGET_REPO>", "required": true, "notes": "must report no whitespace errors"},
    {"command": "rg -n \"<approved distinctive phrase>\" workflow/SESSION_CHECKLIST.md", "cwd": "<TARGET_REPO>", "required": true, "notes": "must find the exact supplied wording"}
  ],
  "required_artifacts": ["small-model-checklist-edit.md"],
  "success_criteria": ["Only workflow/SESSION_CHECKLIST.md changed.", "Both validation commands pass.", "No lifecycle command was invoked by the small model."],
  "repair_policy": {"max_repair_loops": 0, "stop_on_invented_path": true, "stop_on_forbidden_file_touch": true},
  "capability_tier": "tiny-mechanical",
  "required_model_tier": "small"
}
```
