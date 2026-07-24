---
name: product-code-adjacent-canary
description: Run a Fugu Fable 5 representative app-code canary with strict allowlists, focused tests, and rollback proof.
status: candidate
model_eligibility: sonnet-fable5-or-opus
---

# Product-Code-Adjacent Canary

Use this after S37 implementation_general is PASS when a task needs a representative app-code proof before touching real product code.

## Required Contract

- `route_lane` remains `implementation_general`.
- `canary_class` must be `product_code_adjacent`.
- `file_allowlist` must exactly name implementation and test fixture files.
- `test_allowlist` must exactly name focused tests.
- `rollback_policy.required` must be `true`.

## Required Validation

- Route decision is written before code writes.
- Changed files exactly match `file_allowlist`.
- Focused tests pass.
- Rollback proof passes without mutating the worktree.
- Settings, runtime routes, default routes, direct RunPod, and real product code stay untouched.
