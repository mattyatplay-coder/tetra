---
name: local-end-to-end-shipping-loop-canary
description: Run a local Fugu Fable 5 request-to-shipped-code canary with request capture, routing, planning, bounded implementation, tests, review, Teach writeback, and final readiness verdict.
status: candidate
model_eligibility: sonnet-fable5-or-opus
---

# Local End-To-End Shipping Loop Canary

Use this after S40 bounded multi-file product task is PASS.

## Required Contract

- Capture the user request before route/model selection.
- Write route decision and plan before implementation writes.
- Keep implementation inside `file_allowlist` and tests inside `test_allowlist`.
- Run exactly the declared `test_plan.commands` plus current-scope guards.
- Generate rollback proof, review, Teach, and final readiness verdict artifacts.
- Do not mutate settings, runtime routes, default routes, or direct RunPod paths.

## Output Artifacts

- `user-request.json`
- `route-decision.json`
- plan markdown
- write report
- rollback proof
- validation
- review
- Teach doc in the Karpathy Obsidian vault
- final readiness verdict
