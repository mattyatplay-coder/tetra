---
name: quick-low-risk-canary
description: Run a tiny Fugu Fable 5 quick_low_risk docs or housekeeping canary from a validated task packet.
status: candidate
model_eligibility: haiku-or-stronger
---

# Quick Low Risk Canary

Use this only for harmless docs or repo-housekeeping canaries after S34 proof-mode readiness is PASS.

## Input Contract

- A task packet that validates against `.claude/agentic-os/readiness/task-packet.schema.json`.
- `route_lane` must be `quick_low_risk`.
- `model_profile` must be `haiku` or `sonnet`.
- `forbidden_routes` must include `qwen` and `mellum`.

## Allowed Actions

- Write S35-style artifacts under `.gsd/tasks/<slice>/artifacts/`.
- Write a Teach note to the configured Obsidian vault.
- Run declared local validation harnesses.

## Forbidden Actions

- Do not mutate `.claude/settings.json` or `.claude/settings.local.json`.
- Do not promote default routes.
- Do not mutate runtime routing.
- Do not wake, probe, scale, or switch direct RunPod routes.
- Do not edit product code.

## Procedure

1. Validate the packet.
2. Write the route decision artifact before any task artifact.
3. Make the smallest docs or housekeeping artifact change.
4. Run validation.
5. Write Teach only after validation passes.
6. Promote only `quick_low_risk` if every validation check passes.

## Validation

- `node --check .claude/scripts/task-packet-runner.js`
- `node .claude/scripts/task-packet-runner.js self-test`
- `node .claude/scripts/task-packet-runner.js validate .gsd/tasks/S35-gate4-runtime-canary/artifacts/quick-low-risk-canary-task-packet.json`
