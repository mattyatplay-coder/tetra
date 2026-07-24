# FF5 managed worktrees design

Date: 2026-07-12
Slice: `S62-managed-worktrees`
Status: approved for planning

## Goal

Make every substantive FF5 coding session run in an isolated worktree, surface
unfinished work before a new session starts, and remove the registered worktree
only after the user accepts the work and its exact committed HEAD is pushed.

## Scope

This design applies to FF5-managed coding sessions launched through
`./ff5 claude`. It does not change benchmark/replay worktrees created under an
evidence directory, and it does not modify generated `.framework/` helpers.

## Chosen design

FF5 owns a local managed-worktree registry under ignored `.ff5-state/`. A
source repository is never used as the coding target for a managed session.
Instead, FF5 creates a branch and linked checkout in a sibling portable root:

```text
<parent-of-source-repo>/.ff5-worktrees/<source-repo-name>/<slice-id>/
```

The registry records the source repository, worktree path, branch, base ref,
evidence directory, governance ledger, creation time, and eventual acceptance,
push, and teardown proof.

### Session entry

`ff5 worktrees intake --target-repo <source-repo>` reports every active,
blocked, review-pending, or otherwise unfinished managed task as
`uncompleted_tasks`.

`./ff5 claude` uses managed-worktree mode by default. If unfinished tasks exist,
the launcher returns a decision-required result rather than silently creating a
new worktree. The agent must ask the user whether to resume a named task or
start a new one, then record that explicit response. A clean source checkout is
required before FF5 creates a new worktree.

When the user chooses a task, Claude receives the worktree—not the source
checkout—as `FF5_TARGET_REPO` and `AGENTOS_WORKSPACE`.

### Closeout and teardown

`ff5 worktrees close` is fail-closed. It requires all of the following:

1. a registered managed worktree;
2. no uncommitted changes in that worktree;
3. an explicit user-acceptance reference;
4. a committed HEAD;
5. remote proof that the tracked branch contains that exact HEAD; and
6. an explicit `--confirm-teardown` flag.

Only after those checks pass may FF5 use Git's worktree removal operation. It
must never check out, merge, rebase, or otherwise mutate the original source
checkout. It must never fall back to recursive filesystem deletion. The close
command records a `worktree-closeout` artifact, and governed managed sessions
require that artifact in Stage 11 before they can complete.

### Registry maintenance

The intake and status commands reconcile registry entries with `git worktree
list`. Missing paths, missing branches, dirty worktrees, and unmanaged linked
checkouts are visible as warnings or blockers. They are never automatically
deleted. Benchmark/replay worktrees remain outside the registry and are not
cleanup candidates.

## Rejected approaches

### Patch generated framework worktree helpers

Rejected because `.framework/` is generated, retains obsolete workspace
defaults, merges through the source checkout, and has a forced recursive-delete
fallback.

### Documentation-only convention

Rejected because it cannot prevent a launch against a dirty source checkout or
prove acceptance/push before a worktree is removed.

## Interfaces

```text
./ff5 worktrees create --target-repo <source> --slice-id <id> --evidence-dir <dir>
./ff5 worktrees intake --target-repo <source> [--json]
./ff5 worktrees status --target-repo <source> [--json]
./ff5 worktrees close --id <id> --user-acceptance <reference> --confirm-teardown
./ff5 claude ... [--resume <id> | --start-new --user-decision <reference>]
```

Exact option names can be refined in the executable plan, but the safety
properties above are fixed.

## Verification strategy

- Fixture repositories with a local bare `origin` prove creation, intake,
  resume, pushed-HEAD detection, and teardown without external network access.
- Tests prove closeout fails for dirty, unaccepted, uncommitted, or unpushed
  worktrees.
- Launcher tests prove source checkouts are not targets and unfinished work
  requires a user decision.
- Governance tests prove managed sessions require a worktree-closeout artifact.
- Security grep checks the new command for unsafe execution or deletion paths.

## Non-UI review waiver

The user approved a UI-bughunt waiver for this slice. The feature is a
non-rendered CLI/workflow control plane with no browser or visual UI surface.
Code review and CLI/fixture verification remain required.
