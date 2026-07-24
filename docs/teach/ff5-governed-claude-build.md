---
title: Start and close a governed FF5 Claude Code product build
type: teach
teach_type: recipe
status: verified
created: 2026-07-12
repo: FuguFable5
slice_or_task: S61-ff5-governance-enforcement
task_type: governed_product_build
audience_model: coding-agent
source_commit: 5a540e0b73304cfadd29014f74063d143cb177ca plus validated S61 working-tree change
content_hash: c7369e9e7af24ec62b0fc66bfe85c34ed0119a83ff2c9ec7339da545d450d976
sources:
  - docs/features/ff5-governed-claude-build.md
  - .gsd/plans/S61-ff5-governance-enforcement.md
  - .gsd/tasks/S61-ff5-governance-enforcement/artifacts/code-review.md
  - .gsd/tasks/S61-ff5-governance-enforcement/artifacts/verification.md
validation: node workflow/scripts/test-ff5-session-governance.mjs; node workflow/scripts/test-ff5-claude-launcher.mjs; node workflow/scripts/test-ff5-governance-closeout-hook.mjs; ./ff5 test; ./ff5 audit-skills
rollback: Revert only the S61 FF5 control-plane paths; do not change a product target repo to undo this workflow feature.
---

# Start and close a governed FF5 Claude Code product build

## What Was Built

FF5 now starts a governed Claude Code product session from the control-plane
repo, requires an explicit product target, records every workflow stage in a
session ledger, and checks that the stage evidence exists before closeout. This
recipe teaches agents how to use that proven control-plane behavior; it does
not replace a feature-specific plan or task packet.

## When To Use This Recipe

- A user asks to build, fix, integrate, test, or document work in an assigned
  product repository.
- A session must preserve Review, Memory, Knowledge, and Teach proof rather
  than ending after implementation.
- A smaller agent receives an already-created, bounded task packet and needs
  the exact start/close procedure.

## When Not To Use This Recipe

- A one-line informational answer that does not build or modify files.
- A task without an assigned target repository.
- A request to bypass the decision tree, review, memory receipt, feature doc,
  Teach, or validation without explicit user approval.
- An unverified RunPod/model/UI procedure. Create a domain-specific verified
  Teach after its real endpoint and browser proof exists.

## Prerequisites

1. The FF5 checkout exists at `/Users/you/Claude_Fable_5/FuguFable5`.
2. The user has named an existing target repo, for example
   `/Users/you/agentos/agentos-development`.
3. A slice ID and FF5-local evidence directory are chosen.
4. `./ff5 doctor` passes required checks. Optional unavailable services must be
   recorded as warnings, not hidden.
5. Any UI, feature-doc, or Teach waiver has a scope-specific reason and explicit
   user-approval reference before the session begins.

## Governed Build Procedure

1. Change directory to `/Users/you/Claude_Fable_5/FuguFable5`.
2. Read `workflow/README.md`, `workflow/SESSION_CHECKLIST.md`, and
   `workflow/WORKFLOW_SOP.md`. Choose a lead persona before deep work.
3. Run `./ff5 doctor` and preserve unrelated dirty-tree changes.
4. Start the session with:
   `./ff5 claude --target-repo <assigned-repo> --slice-id <slice-id> --evidence-dir <ff5-evidence-dir>`.
5. If no UI is changed, add only a user-approved waiver:
   `--ui-review waived --ui-review-reason "<exact scope reason>" --ui-review-approval "<user approval reference>"`.
6. Open the generated `session-checklist.md` and ledger. Confirm `target_repo`
   and `AGENTOS_WORKSPACE` are the assigned repo.
7. Complete and evidence stages 1–6 in order: Orchestrate, Recall, Research,
   Approach, Plan, and Build. Use the task packet and lane for product changes;
   never write product implementation inside FF5.
8. Complete Stage 7 Review. Save `code-review` evidence. For a UI task, run
   bughunt-ui and save its evidence; otherwise retain the approved UI waiver.
9. Complete Stage 8 deploy/promote proof, or record contained-harness verified,
   not promoted, with current test/runtime evidence.
10. Complete Stage 9 only after verification: save concise verified findings to
    the configured durable store and write `memory-receipt.md` with the store
    path/node and persistence proof.
11. Complete Stage 10: write the feature manual and Teach manual, then run
    `node workflow/scripts/emit-teach-contract.mjs <teach.md> <out-dir>` and
    `node <out-dir>/<teach-slug>-verifier.mjs <evidence-dir> <packet-path>`.
12. Write a handoff, mark Close, and run
    `./ff5 governance check --ledger <session-governance.json>`. Do not call
    the task done unless it reports `PASS`.

## Inputs And Parameters

| Input | Valid values | Effect |
|---|---|---|
| `target-repo` | Existing directory | Product work location and lifecycle workspace. |
| `slice-id` | Letters, digits, `.`, `_`, `-` | Session identity; cannot silently switch targets. |
| `evidence-dir` | FF5-local writable directory | Ledger, checklist status, receipts, and artifacts. |
| `ui-review` | `required` or approved `waived` | Determines whether Review requires bughunt-ui evidence. |
| `feature-doc`, `teach` | `required` or approved `waived` | Required by default for durable knowledge. |
| `AGENTOS_VAULT` | Sibling project vault | Default durable destination named by Stage 9 receipt. |

## Files And Entry Points

- `ff5` — routes `claude`, `governance`, test, audit, and runtime commands.
- `workflow/scripts/ff5-claude-launcher.mjs` — validates target and starts
  Claude with target context.
- `workflow/scripts/ff5-session-governance.mjs` — ordered ledger, evidence, and
  closeout validation.
- `.claude/hooks/ff5-governance-closeout.sh` — defense-in-depth completion
  guard.
- `workflow/SESSION_CHECKLIST.md` and `workflow/WORKFLOW_SOP.md` — human
  decision tree and stage tasks.

## Routing And Runtime Flow

The launcher resolves the target directory to a realpath, creates the ledger in
the FF5 evidence directory, exports FF5/target/ledger environment variables,
and runs `claude --add-dir <target>`. Claude loads target instructions with
`CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1`. Each ledger stage records
artifact paths. The closeout hook invokes the same governance check when a
whole-task completion claim is detected.

For a RunPod model + UI task, this governance recipe is only the outer loop.
The feature-specific Teach must additionally prove: exact model identity and
license, endpoint/worker health, handler input/output contract, every UI
control-to-payload mapping, route/queue/storage/result flow, browser UX proof,
and rollback. Do not call that integration verified without those artifacts.

## Validation Commands

```bash
node workflow/scripts/test-ff5-session-governance.mjs
node workflow/scripts/test-ff5-claude-launcher.mjs
node workflow/scripts/test-ff5-governance-closeout-hook.mjs
./ff5 test
./ff5 audit-skills
./ff5 governance check --ledger <session-governance.json>
```

Expect the first five commands to pass. The governance check is intentionally
nonzero until every stage has current evidence or an approved waiver.

## Review Checklist

- Confirm target repo is explicit, exists, and is not inferred from an old path.
- Confirm stages cannot complete out of order.
- Confirm a skip has reason, approval reference, and evidence.
- Confirm Review has code-review evidence and either bughunt-ui or a recorded
  approved waiver.
- Confirm Memory has a real durable-store receipt.
- Confirm Knowledge has feature-doc, Teach, emitted packet, and verifier proof.
- Confirm no product implementation was accidentally written under FF5.

## Common Failure Modes

| Symptom | Cause | Fix and proof |
|---|---|---|
| `--target-repo` fails | Path is absent or not a directory. | Correct the path; rerun launcher dry-run. |
| Review cannot complete | UI policy pending or evidence missing. | Decide policy with user approval, add code review/bughunt evidence. |
| Knowledge cannot complete | Feature doc or Teach missing. | Write both, emit contract, run verifier. |
| Stop hook blocks completion | Ledger check fails. | Read blockers, finish/waive with evidence, re-run check. |
| Small agent drifts | Packet too broad or lacks discovery evidence. | Regenerate from Teach; use a strong model for research/plan/review. |

## Rollback

1. Do not edit `.framework/`; it is generated.
2. Revert only FF5 launcher, governance, hook/configuration, workflow docs, and
   tests from the S61 change set.
3. Re-run `./ff5 test`, `./ff5 audit-skills`, and a launcher dry-run.
4. Do not revert or modify the assigned product repo unless its task requires it.

## How To Turn This Into A Skill

Use a trigger such as “start a governed FF5 build.” Require target repo, slice
ID, evidence directory, the three workflow reads, a current session ledger, and
a passing governance check at completion. Smaller models may perform only
emitted bounded task-packet steps; the harness owns planning, review, waiver
decisions, validation, and closeout.

## Exact Build Steps For The Small-Model Packet

1. Read the assigned task packet and confirm its only allowed file is
   `workflow/SESSION_CHECKLIST.md`.
2. Apply the one approved wording correction exactly; do not add, delete, or
   reorder any other checklist content.
3. Run `git diff --check -- workflow/SESSION_CHECKLIST.md` from the target repo
   and stop if it fails.

## Small-Model Task Packet

```yaml
lane_id: tiny-mechanical
target_repo: <TARGET_REPO>
evidence_dir: <EVIDENCE_DIR>
summary: Apply one already-approved wording correction to the FF5 session checklist.
user_request: Change only the exact approved wording in workflow/SESSION_CHECKLIST.md. Do not alter stage order, waivers, routing, or product code.
allowed_files:
  - path: workflow/SESSION_CHECKLIST.md
    state: existing
    reason: One pre-approved documentation correction.
forbidden_files:
  - .env
  - configs/routes/routes.json
  - configs/models/models.json
  - node_modules
  - .git
validation_commands:
  - command: git diff --check -- workflow/SESSION_CHECKLIST.md
    cwd: <TARGET_REPO>
    required: true
required_artifacts:
  - gate-completion
success_criteria:
  - Only workflow/SESSION_CHECKLIST.md changed.
  - The approved wording is present exactly once.
  - The focused validation command passes.
capability_tier: tiny-mechanical
required_model_tier: small
discovery_evidence:
  - source: This verified Teach manual and the assigned task packet.
    summary: The request is one pre-approved checklist wording correction with no behavior change.
rollback_path: git restore -- workflow/SESSION_CHECKLIST.md
```
