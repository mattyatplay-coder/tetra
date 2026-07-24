# FF5 automation scripts: worktree-setup + close-slice

Shipped 2026-07-22 (slice S100-ff5-automation-scripts, commits 8b1fb03 + 48db71a).

## Problem

Two recurring failure modes in managed product sessions:

1. **Worktree ritual tax** — every slice re-discovered the same ~20-30 min of
   setup: node_modules symlinks from primary, backend/.env copy, `next dev
   --webpack` (Next 16 turbopack rejects the out-of-tree symlink), port 3010 +
   FRONTEND_URL pins, 8GB ts-jest heap.
2. **Skipped or bitten closes** — S85-B and S96 merged their PRs but skipped
   FF5 Close entirely; S90 PR #98 failed CI Format Check because pinned
   test_commands never ran prettier.

## What was built

### `workflow/scripts/worktree-setup.sh --source-repo <primary> --slice-id <id>`

Run once after `./ff5 worktrees create`. It:

- resolves the managed worktree path (mirrors `safeSegment()` sanitization)
  and verifies it is a registered git worktree;
- symlinks `frontend/node_modules` and `backend/node_modules` from primary —
  idempotent four-way handling: absent→link, expected-symlink→skip,
  wrong-target symlink→FAIL, real directory→leave with notice (independent
  installs are valid);
- copies `backend/.env` from primary if missing;
- WARNs (never fails) on busy port 3010 (another worktree may hold it — prints
  the lsof holder) and on dirty primary;
- prints the three ready-to-run commands (webpack dev on 3010, 8GB-heap jest,
  FRONTEND_URL playwright).

### `workflow/scripts/close-slice.sh --source-repo <primary> --slice-id <id>`

Closeout PRE-FLIGHT — `./ff5 worktrees close` remains the enforcement gate;
this catches what historically slipped before it. Ordered, stops at first
failure:

1. prettier --write on files changed vs the registry `base_sha` (NUL-delimited,
   space-safe); dirty tree afterwards → STOP "commit formatting first".
2. PR on the managed branch must be `MERGED` (`gh pr view` — prints url +
   headRefName so a renamed PR head is visible; OPEN/CLOSED/no-PR → STOP).
3. `./ff5 governance check --ledger <bound-ledger> --json` shell-out; only
   `Close is pending|in_progress` and managed-worktree-closeout blockers are
   filtered. `Close is blocked` and check errors (FAIL with no blockers array)
   surface as STOP.
4. Emits the exact `./ff5 worktrees close` command — teardown stays a human
   (CEO-accepted) action; the script never removes anything.

### `workflow/scripts/test-worktree-setup.sh`

Fixture smoke test (throwaway repo + linked worktree under mktemp): symlink
creation, idempotent re-run, real-dir passthrough, wrong-target failure,
missing-worktree failure. Part of the slice test_command.

## Wiring

`workflow/SESSION_CHECKLIST.md`: setup step after the managed launch line;
close-slice pre-flight before the `worktrees close` line.

## Limits

- close-slice positive path (all gates green) has not run against a real
  merged slice yet — first real close exercises it; negative paths and the
  blocker filter are unit-checked.
- Port/heap/webpack values are agentos-development facts; other target repos
  may need different pins (scripts print, not enforce, those commands).

## Rollback

`git revert 48db71a 8b1fb03`. Scripts are additive; only two SESSION_CHECKLIST
lines touch existing content.
