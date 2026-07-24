---
name: implementation-general-canary
description: Run a tiny Fugu Fable 5 implementation_general canary with exact file allowlisting.
status: candidate
model_eligibility: sonnet-fable5-or-opus
---

# Implementation General Canary

Use this after S35 quick_low_risk and S36 local_scanning are PASS when the task is a tiny non-product-code implementation change.

## Input Contract

- A task packet that validates against `.claude/agentic-os/readiness/task-packet.schema.json`.
- `route_lane` must be `implementation_general`.
- `file_allowlist` must name every implementation file before editing.
- `forbidden_routes` must include `qwen` and `mellum`.

## Allowed Actions

- Write only files declared in `file_allowlist` as implementation targets.
- Write S37-style artifacts under `.gsd/tasks/<slice>/artifacts/`.
- Write a Teach note to the configured Obsidian vault.
- Run declared local validation harnesses.

## Forbidden Actions

- Do not edit product code in this canary.
- Do not mutate `.claude/settings.json` or `.claude/settings.local.json`.
- Do not promote default routes.
- Do not mutate runtime routing.
- Do not wake, probe, scale, or switch direct RunPod routes.
- Do not change implementation files outside `file_allowlist`.

## Validation

- `node --check .claude/scripts/implementation-general-canary.js`
- `node .claude/scripts/implementation-general-canary.js self-test`
- `node .claude/scripts/implementation-general-canary.js run-canary`
- `node .claude/scripts/implementation-general-canary.js validate`
