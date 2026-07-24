---
name: real-product-code-canary
description: Run a constrained Fugu Fable 5 real product-code canary with one code file, one test, exact allowlists, and rollback proof.
status: candidate
model_eligibility: sonnet-fable5-or-opus
---

# Real Product-Code Canary

Use this only after S38 product-code-adjacent is PASS.

## Required Contract

- `route_lane` remains `implementation_general`.
- `canary_class` must be `real_product_code`.
- `file_allowlist` must contain exactly one existing code file and one focused test file.
- `test_allowlist` must contain exactly the focused test.
- `rollback_policy.required` must be `true`.

## Required Validation

- Route decision is written before code writes.
- Changed files exactly match `file_allowlist`.
- Focused test passes.
- Rollback proof passes without mutating the worktree.
- Settings, runtime routes, default routes, and direct RunPod stay untouched.
