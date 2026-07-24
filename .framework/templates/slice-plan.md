---
slice_id: SXX
status: in-progress
test_command: ""
kill_criteria: []
deploy_plan: []
---

# SXX: <one-line slice title>

## Goal

What does "done" look like? One paragraph. No filler.

## Requirements

Numbered, in "shall" form, each with a verifiable acceptance criterion.
Non-functional requirements carry a measurable target — a number, not an adjective.

- **REQ-1** — The system shall <behavior>. *Accept:* <observable check a reviewer can run>.
- **REQ-2** — The system shall <behavior>. *Accept:* <observable check>.
- **NFR-1** — <quality> shall be <target with a number, e.g. "p95 < 200ms", "≤ 33GB VRAM">.

## Scope

What's in. What's out. Explicit non-goals matter as much as goals.

## Artifacts

Every entry cites the requirement(s) it serves — untraceable work is scope drift.

- `path/to/file` — what it is, why it exists (REQ-1)
- `path/to/script` — what it does (REQ-2, NFR-1)

## Test plan

How a fresh reviewer (or Reality-Checker) can verify this works without
trusting the author. Concrete commands, expected outputs.

## Frontmatter contract (read before editing)

The frontmatter is parsed by `.framework/scripts/reality-check.sh`. Keys:

- `slice_id` — short ID matching the file basename (e.g., `S08`).
- `status` — `in-progress` while you work; flip to `promote-candidate` when
  ready to ship. Reality-Checker BLOCKs anything that isn't
  `promote-candidate`.
- `test_command` — single shell command, run with `--repo-path` as cwd.
  Non-zero exit = BLOCK. Leave empty `""` to skip (NEEDS_INFO).
- `kill_criteria` — list of conditions that should kill this work / roll it
  back. **At least one entry required** or Reality-Checker BLOCKs.
- `deploy_plan` — ordered list of deploy steps (commit, push, PR, etc.).
  **At least one entry required** or Reality-Checker BLOCKs.

Both lists use YAML block syntax:

```yaml
kill_criteria:
  - "if X happens"
  - "if Y regresses"
deploy_plan:
  - "git push origin <branch>"
  - "open PR against main"
  - "merge after CI green"
```

## Lifecycle

1. Copy this template to `.gsd/plans/SXX.md`, fill it out.
2. Reference the plan from `.gsd/STATE.md` Slices list.
3. Work. Update artifacts + test plan as code lands.
4. When ready: flip `status: in-progress` → `status: promote-candidate`.
5. Run `/promote --slice-id SXX` (or `.framework/scripts/promote.sh ...`).
6. On PASS: follow `deploy_plan`. On BLOCK/NEEDS_INFO: fix and re-run.
