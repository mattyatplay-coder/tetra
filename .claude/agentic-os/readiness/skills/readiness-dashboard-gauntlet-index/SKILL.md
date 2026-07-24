---
name: readiness-dashboard-gauntlet-index
description: Build the Fugu Fable 5 readiness dashboard and gauntlet index from canonical S31-S41 evidence while separating proven, designed-only, missing, and blocked work.
status: candidate
model_eligibility: local-scanning-or-stronger
---

# Readiness Dashboard / Gauntlet Index

Use this after S41 local shipping loop canary is PASS.

## Contract

- Treat tracked S31-S41 artifacts as canonical readiness evidence.
- Keep untracked S26-S30/Fugu/Gemma/OpenCode evidence in a separate non-canonical section.
- Do not declare system readiness when blockers remain.
- Separate `proven_gates`, `designed_only_gates`, `missing_implementation`, and `blockers`.
- Include a gauntlet index with commands or next actions.

## Commands

- `node .claude/scripts/readiness-dashboard-gauntlet-index.js run`
- `node .claude/scripts/readiness-dashboard-gauntlet-index.js validate`
- `node .claude/scripts/readiness-dashboard-gauntlet-index.js self-test`
