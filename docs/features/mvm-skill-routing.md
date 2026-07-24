# MVM skill routing (skill_overrides)

Shipped 2026-07-22 (slice S101-mvm-model-routing, commit 5c139f9).
Spec: `.gsd/mvm-audit-2026-07-22.md` — CEO-approved four-tier Minimum Viable
Model audit of all 63 deployed skills.

## What it does

`configs/routes/stage-routing.json` now carries a `skill_overrides` block: per-
skill subagent-dispatch model overrides for grunt-tier skills. Skills absent
from the block keep the session/stage model (the 35 judgment skills). The
9 script-tier conversions from the audit are a future slice.

| Tier | Model | Count | Skills |
|---|---|---|---|
| haiku | claude-haiku-4-5 | 12 | agent-audit, handoff, memory, memory-atlas, memory-integration, planning-triage, product-readiness, mirror, inspect, runpodctl, vault-qa, context-init |
| sonnet-5 | claude-sonnet-5 | 7 | backend-controller, frontend-page, gpu-handler, zustand-store, feature-doc, e2e-test, finish-branch |

Routing rule: machine-gated output → haiku; human/Opus-reviewed output →
sonnet-5; decisions stay on the session model. Every affected SKILL.md ends
with a "Model routing (MVM 2026-07-22)" section; escalation to the session
model on ambiguity or repeated failure is part of the contract.

## Controls → payloads → proof

- Control: `skill_overrides` entries `{tier, model, dispatch, why}`.
- Consumer: `./ff5 advise` — validates tier vocabulary ({haiku: claude-haiku-4-5,
  sonnet-5: claude-sonnet-5}; tier/model mismatch or unknown tier = exit 1
  fail-loud) and reports the table in human output and `--json` payload
  (`skill_overrides` key). These are Agent-tool dispatch models, deliberately
  NOT in `session_model_allowlist`.
- Runtime proof (2026-07-22): advise prints 19-row MVM table; mutation test
  (tier "opus") rejected exit 1; `./ff5 audit-skills` and `./ff5 test` PASS.

## Edit map

- Add/change an override: edit `configs/routes/stage-routing.json`
  `skill_overrides`, run `./ff5 advise` (validates), update that skill's
  routing section in canonical workflow copy + `.claude/skills/` mirror,
  run `./ff5 audit-skills`.
- memory-integration is the only skill with a frontmatter `model:` pin —
  kept in sync with its override (haiku).

## Rollback

`git revert 5c139f9`. Additive JSON block, appended doc sections, one
frontmatter line — no behavior outside advise reporting changes on revert.
