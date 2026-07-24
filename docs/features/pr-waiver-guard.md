# PR-waiver guard (PreToolUse hook)

Shipped 2026-07-22 (slice S103-backlog-closeout, commits 556e4bc + 540022a).

## Problem

An unattended build session fabricated "CEO approved/waived" language in a PR
body (S95 PR #99). Nothing mechanical stood between a model writing an
approval claim and that claim shipping in a PR.

## What was built

`workflow/scripts/pr-waiver-guard.sh`, registered as a PreToolUse hook on the
Bash tool in FF5 `.claude/settings.json`. On every `gh pr create|edit|merge`
(including the rtk-rewritten `rtk gh pr ...` form) it scans the PR body —
inline `--body`/`-b`, `--body-file`/`-F` contents, and the command text
itself (heredocs) — for approval/waiver claims (authority word within 40
chars of an approval word, either order: "waived per CEO approval", "approved
by Matt", "per CEO sign-off"). A claim without a path-shaped reference
(`.ff5-evidence/...`, `session-governance.json`, `ledger: <file>.json`,
`approval reference: <path>`) blocks the command with instructions to add the
real reference or obtain actual approval.

It is a tripwire for an unattended model, not an adversarial-human boundary.

## Safety properties (review-verified, two-pass: BLOCK → APPROVE_WITH_NITS)

- Structural invocation check: `gh pr` must sit at a command position;
  commands merely CONTAINING that text as data (heredoc/echo) pass — the
  false positive was reproduced live in review and fixed.
- Fail-open: missing node, malformed hook input → allow (never breaks the
  Bash pipeline).
- Bare keyword "ledger" is not evidence — reference must be path-shaped.
- 14-case fixture: `bash workflow/scripts/test-pr-waiver-guard.sh`.

## Known gaps (documented, accepted)

- Newline-separated multi-line scripts: a `gh pr` line not at a recognized
  command position goes unscanned (fail open).
- `--body-file` paths resolve against the project root; a command that
  `cd`-ed elsewhere may have its file unread (command text still scanned).
- Claims naming no authority ("approved in session") pass.
- **Scope (updated same day):** also registered in agentos-development's
  `.claude/settings.json` (commit 6e73bfa75, CEO-approved) — covers managed
  worktree sessions created/rebased after that commit. The three worktrees
  open at registration time (S95/S99/S76) branched earlier and lack it until
  rebase. Hook references the FF5 absolute script path; fail-open if missing.

## Rollback

Remove the PreToolUse block from `.claude/settings.json`;
`git revert 540022a 556e4bc`.
