---
name: local-scanning-canary
description: Run a read-only Fugu Fable 5 local_scanning canary that produces cited readiness status indexes.
status: candidate
model_eligibility: gemma-scout-or-haiku
---

# Local Scanning Canary

Use this only for read-only artifact/status scans after S34 proof-mode readiness and S35 quick-low-risk canary are PASS.

## Input Contract

- A task packet that validates against `.claude/agentic-os/readiness/task-packet.schema.json`.
- `route_lane` must be `local_scanning`.
- `model_profile` must be `gemma-scout` when route truth proves it, otherwise `haiku` fallback.
- `forbidden_routes` must include `qwen` and `mellum`.

## Allowed Actions

- Read declared JSON artifacts.
- Write S36-style artifacts under `.gsd/tasks/<slice>/artifacts/`.
- Write a Teach note to the configured Obsidian vault.
- Run declared local validation harnesses.

## Forbidden Actions

- Do not edit product code.
- Do not mutate `.claude/settings.json` or `.claude/settings.local.json`.
- Do not promote default routes.
- Do not mutate runtime routing.
- Do not wake, probe, scale, or switch direct RunPod routes.
- Do not include uncited status claims.

## Validation

- `node --check .claude/scripts/local-scanning-canary.js`
- `node .claude/scripts/local-scanning-canary.js self-test`
- `node .claude/scripts/local-scanning-canary.js validate .gsd/tasks/S36-local-scanning-canary/artifacts/readiness-status-index.json`
