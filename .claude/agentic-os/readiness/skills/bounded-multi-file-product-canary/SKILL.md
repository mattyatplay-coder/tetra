---
name: bounded-multi-file-product-canary
description: Run a constrained Fugu Fable 5 multi-file product task canary with exact allowlists, declared test plan, rollback proof, and context handoff trigger.
status: candidate
model_eligibility: sonnet-fable5-or-opus
---

# Bounded Multi-File Product Canary

Use this only after S39 real_product_code is PASS.

## Required Contract

- `route_lane` remains `implementation_general`.
- `canary_class` must be `bounded_multi_file_product_task`.
- `file_allowlist` must name all code and test files before editing.
- `test_plan.commands` must be declared before editing.
- `rollback_policy.required` must be `true`.
- `context_budget.handoff_trigger` must stop before compacting or expanding beyond the allowlist.

## Required Validation

- Route decision is written before code writes.
- Changed files exactly match `file_allowlist`.
- Declared test plan passes.
- Rollback proof passes without mutating the worktree.
- Settings, runtime routes, default routes, and direct RunPod stay untouched.
