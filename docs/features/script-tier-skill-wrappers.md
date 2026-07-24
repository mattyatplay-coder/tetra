# Script-tier skill wrappers (MVM tier 1)

Shipped 2026-07-22 (slice S102-script-tier-skills, commits 263be46 + faee765).
Completes the CEO-approved MVM audit's script tier
(`.gsd/mvm-audit-2026-07-22.md`), after S101 shipped tiers 2/3.

## Problem

The 9 deterministic skills (audit-skill, workspace-health, memory-search,
mirror-status, kb-ingest, vb-motion-quality, planning-ingest,
product-checkpoint, task-lifecycle) all had live backing scripts already —
but each invocation loaded a 90-165-line SKILL.md of interpretive prose into
context, and nothing stopped a session from re-deriving the checks by hand
instead of running the script.

## What was built

Each SKILL.md became a ~55-line wrapper with a **script-first contract**:

> Run the script. Report its output. Act only on a non-zero exit or reported
> blockers. Do not re-derive its checks by hand. Escalate to session-model
> judgment only on failure.

plus the exact command block(s) and a pointer to a companion reference file
holding everything else verbatim (rubrics, state tables, hard rules,
gotchas, provenance). References load only on failure/ambiguity.

- Canonical-file skills (7): `workflow/<stage>/<skill>.md` +
  `workflow/<stage>/<skill>-reference.md`; deployed copies mirrored
  (memory-search and task-lifecycle deploys are symlinks — canonical edit
  suffices).
- Deployed-only skills (2): `.claude/skills/audit-skill/` and
  `.claude/skills/vb-motion-quality/` each carry `reference.md` beside
  SKILL.md.
- audit-skill's wrapper pins `./ff5 audit-skills` as THIS repo's command
  (the standalone script defaults to a different repo's framework dir).

Numbers: 9 wrappers total ~540 lines vs ~1,120 before — ~52% less loaded per
invocation, with zero facts deleted (review-verified; two drops caught and
restored in faee765).

## Verification

`./ff5 audit-skills` PASS 0 WARN; `./ff5 test` clean; memory-search smoke
run exit 0; canonical/deployed parity `cmp` 5/5; code review compared every
wrapper+reference against its pre-commit original line-by-line.

## Rollback

`git revert faee765 263be46` — docs only; backing scripts untouched.
