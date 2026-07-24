# task-lifecycle — reference

Read only when a stage/status question comes up; the wrapper
(`task-lifecycle.md` / `/task-lifecycle`) is the operating procedure.

## Required stages

`intake`, `recall`, `research`, `plan`, `plan_review`, `implementation`,
`code_review`, `bughunt`, `verification`, `milestone`, `user_review`.

Most stages must be `complete` with at least one artifact. `research`,
`implementation`, `code_review`, and `bughunt` may be `skipped` only with a
clear skip reason — allows docs-only or framework-only work without
pretending a UI bughunt happened.

`ready_for_user_review: true` means every required stage is complete or
explicitly skipped where allowed. Any blocker means continue the lifecycle
instead of handing the work to the user.

## When to use

- Starting a substantive framework or product slice.
- Before telling the user a task is ready for review.
- When resuming a slice and you need to know which gate is missing.
- After `/auto-slice`, `/plan-review`, `/code-review`, `/bughunt-ui`, or
  `/promote` produces an artifact that should be pinned to the task.

## When NOT to use

- One-line shell answers; tiny bug fixes exempt from planning governance.
- As a replacement for the individual review skills — it records their
  artifacts, it does not perform reviews.
- To edit product repos — the checker only writes under `.gsd/tasks/`.

## Skip example

```bash
bash .framework/scripts/task-lifecycle.sh \
  --slice-id <slice-id> --mark --stage bughunt --status skipped \
  --skip-reason "Framework-only shell/docs slice; no rendered UI surface." \
  --artifact .gsd/plans/<slice-id>.md
```

## What this is NOT

- NOT an orchestrator — `/auto-slice` decides next actions; this records
  whether evidence exists.
- NOT a code reviewer, UI tester, or reality checker.
- NOT a replacement for `.gsd/STATE.md` — STATE is workspace-level;
  `.gsd/tasks/<slice-id>/` is the per-task evidence binder.
