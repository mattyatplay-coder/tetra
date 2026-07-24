# FF5 managed worktrees

Slice: `S62-managed-worktrees`
Ship date: 2026-07-12
Status: locally verified and review-clean; final governed closeout remains required.

## What it does

FF5 now runs each product-coding session in a registered linked Git worktree
instead of the caller's primary source checkout. At entry it inventories
unfinished sessions, requires an explicit user choice to resume or start new
work, and launches Claude only against the reported linked checkout. At exit,
FF5 removes that checkout only after user acceptance, a clean tree, committed
slice work, and an exact recorded remote SHA match; it then binds post-remove
proof into the session governance ledger.

## How it works

`./ff5 worktrees` routes to the native manager at
[`workflow/scripts/ff5-managed-worktrees.mjs`](../../workflow/scripts/ff5-managed-worktrees.mjs).
Each primary source repository gets an ignored, per-source registry under
`.ff5-state/managed-worktrees/`; a hash-derived lock serializes changes. New
worktrees live only at `<source-parent>/.ff5-worktrees/<source-name>/<slice-id>`
on an `ff5-worktree/<source-name>/<slice-id>` branch.

```text
primary source -> intake -> user resume/start-new decision
  -> create/resume registered linked checkout -> governance init + bind
  -> Claude edits reported target_repo only
  -> commit + push + user acceptance -> close preconditions
  -> git worktree remove -> closed registry + worktree-closeout.md
  -> governance worktree-closeout binding -> Stage 11 can pass
```

Key seams:

- Source, path, and branch invariants: `ff5-managed-worktrees.mjs:99-146, 254-281`.
- Atomic registry and lock: `ff5-managed-worktrees.mjs:164-223`.
- Creation from a frozen base SHA: `ff5-managed-worktrees.mjs:321-397`.
- Resume and bind verification: `ff5-managed-worktrees.mjs:398-467`.
- Fail-closed closeout: `ff5-managed-worktrees.mjs:564-630`.
- Launcher decision and bootstrap transaction: `ff5-claude-launcher.mjs:147-289`.
- Governance closeout binding and revalidation: `ff5-session-governance.mjs:377-444, 506-560`.

## Default parameters

| Input | Default / valid form | Effect |
|---|---|---|
| `--target-repo` | Required primary Git checkout | Never the coding checkout; FF5 rejects a non-root or non-primary source. |
| `--slice-id` | Required for new work; safe `[A-Za-z0-9._-]` ID | Identifies registry record, branch, and fixed worktree path. |
| `--resume <id>` | Optional, mutually exclusive with `--start-new` | Reuses one existing registered worktree after an explicit user decision. |
| `--start-new` + `--user-decision` | Required when bypassing unfinished work | Records why the user chose a new slice rather than automatic bypass. |
| `--evidence-dir` | Required | Stored on creation; every resume must use that exact directory. |
| `--base <ref>` | Current source branch | Resolved inside the lock to an immutable commit SHA before worktree creation. |
| `--remote <name>` | `origin`, create only | Recorded as an immutable closeout target; close checks its exact branch ref. |
| `--user-acceptance` | Required to close | User-message/reference proving acceptance after commit and push. |
| `--confirm-teardown` | Required Boolean flag | Makes deletion intentional; FF5 never force-removes. |
| Git subprocess timeout | 30 seconds | Applies to bounded Git/manager operations, not the interactive Claude process. |
| `FF5_MANAGED_WORKTREE_STATE_DIR` | Test-only override | Lets fixtures isolate registry state when `NODE_ENV=test`; production state stays under FF5. |

## Tuning for iterations

- To continue a failed governance bootstrap, run `intake`, show the
  `bootstrap_failed` record, then resume that exact ID with a new user decision.
  Do not create a competing worktree with the same ID.
- To use a non-`origin` deployment remote, set `--remote <name>` only at
  creation. FF5 records `refs/heads/<managed-branch>` and later requires that
  remote SHA to equal the local worktree `HEAD` exactly.
- Keep the default sibling root. It is intentionally not configurable: a fixed
  path makes orphan detection and safe registry reconciliation possible.
- Use a fresh slice ID rather than reusing a closed one. Closed records remain
  durable history and ID reuse is rejected.

Example entry after the user chooses a new task:

```bash
./ff5 worktrees intake --target-repo /path/to/agentos-development --json
./ff5 claude --target-repo /path/to/agentos-development \
  --slice-id S63-example --start-new \
  --user-decision "User chose a new task after reviewing unfinished sessions." \
  --evidence-dir /path/to/FuguFable5/.ff5-evidence/S63-example --dry-run --json
```

## Troubleshooting

| Symptom | Likely cause | Fix and proof |
|---|---|---|
| `UNFINISHED_PROJECT_DECISION_REQUIRED` | A non-closed registry record exists. | Show `uncompleted_tasks` to the user. Use `--resume <id> --user-decision ...` or `--start-new --user-decision ...`. |
| `REGISTRY_LOCKED` | A prior process left the per-source lock. | Do not delete it automatically. Inspect the lock and `intake`; recover only with an operator decision. |
| Resume says source must be clean | The primary checkout has WIP. | Preserve it, stabilize or commit it outside this session, then resume. The managed target may be dirty while coding. |
| Resume/bind says worktree is not registered by Git | The path was removed, replaced, or is the wrong branch. | Do not launch it. Inspect `git worktree list --porcelain` from the source and resolve the registry discrepancy. |
| `CLOSEOUT_BLOCKED` | Missing acceptance, uncommitted/dirty work, no slice commits, or remote SHA mismatch. | Fix the named precondition; never use force removal. |
| Governance closeout remains `pending` | The final artifact/ledger/registry proof does not match. | Re-run `close` idempotently after inspecting the listed artifact and registry; it never removes a closed worktree twice. |
| Governance check says target is missing | A managed worktree was removed without a valid binding. | Restore the closed registry/closeout proof through the manager; do not manually mark Stage 11 complete. |

## Build/edit map

| Change | Start here |
|---|---|
| Worktree safety, registry fields, Git operations | `workflow/scripts/ff5-managed-worktrees.mjs` |
| User entry, decision, Claude environment | `workflow/scripts/ff5-claude-launcher.mjs` |
| Stage 11 marker and policy resumption | `workflow/scripts/ff5-session-governance.mjs` |
| Local bare-Git safety fixture | `workflow/scripts/test-ff5-managed-worktrees.mjs` |
| Launcher target/decision fixture | `workflow/scripts/test-ff5-claude-launcher.mjs` |
| Governance binding fixture | `workflow/scripts/test-ff5-session-governance.mjs` |
| Decision rationale and kill criteria | `.gsd/plans/S62-managed-worktrees.md` |

The design deliberately rejects automatic cleanup, source-checkout mutation,
branch force deletion, `rm`, merge, checkout, and rebase. It uses Git's normal
`worktree remove` only after all recorded gates pass.

## 🚀 Build-on potential — top 5

Ideas only, not roadmap commitments.

1. **Human-readable unfinished-work dashboard** — Unlocks a concise session
   chooser on top of `intake`; leverage is the already structured
   `uncompleted_tasks` report. Effort: S.
2. **Stale-lock diagnostic command** — Unlocks guided recovery without unsafe
   automatic deletion; leverage is the existing lock file metadata. Effort: S.
3. **Per-session disk-usage report** — Unlocks safe cleanup prioritization;
   leverage is the fixed sibling-root hierarchy and registry timestamps.
   Effort: S.
4. **PR/CI evidence attachment** — Unlocks externally visible proof of the
   exact pushed head; leverage is `pushed_head`, `closeout_artifact`, and the
   governance ledger. Effort: M.
5. **Cross-repo managed-session inventory** — Unlocks an operator overview of
   multiple product repos; leverage is one hash-keyed registry per source.
   Effort: M.

## Provenance

- Plan: `.gsd/plans/S62-managed-worktrees.md`.
- Design: `docs/superpowers/specs/2026-07-12-ff5-managed-worktrees-design.md`.
- Code commits: `ceca4fe`, `1a24223`, `9930a72`, `0ca3efc`, `fb23ca0`.
- Focused validation: `test-ff5-managed-worktrees.mjs`,
  `test-ff5-claude-launcher.mjs`, and `test-ff5-session-governance.mjs`.
