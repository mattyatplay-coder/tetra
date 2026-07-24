# Session Checklist

Use this as the mechanical runbook. Check a box only when current evidence proves it.

Skill references below are stage paths; the Skill tool takes only the final segment (`1_ORCHESTRATE/task-lifecycle` → invoke `task-lifecycle`).

## 1. Orchestrate

- [ ] **MANDATORY FIRST: Consult docs/FUGU_MODEL_ROUTING.md decision tree (Q1-Q4 + small-open branch).** Determine capability_tier, required model tier, and whether this is tiny-mechanical (9-12B qualified small only if Teach + emitted .task-packet.json + verifier + discovery_evidence are present). Record the chosen tier and justification. Never route research/plan/review/security to small models.
- [ ] Restate the user goal as concrete requirements.
- [ ] Start `1_ORCHESTRATE/task-lifecycle`.
- [ ] Run `1_ORCHESTRATE/workspace-health` for major work or unfamiliar repo state.
- [ ] Run `./ff5 worktrees intake --target-repo <source-repo> --json` before product launch.
- [ ] If `uncompleted_tasks` is non-empty, show the user the slice IDs, status, paths, and bootstrap state; ask whether to resume one or start a new task.
- [ ] Record the user's answer with `--user-decision`; never resume or bypass unfinished work automatically.
- [ ] Start with `./ff5 claude --target-repo <source-repo> ...` and record its reported managed linked `target_repo`. Build only in that linked checkout, never in the primary source checkout.
- [ ] After worktree create: run `workflow/scripts/worktree-setup.sh --source-repo <source-repo> --slice-id <id>` (node_modules symlinks, backend/.env, webpack/port/heap commands).
- [ ] If this is a synthetic build, workflow trial, prototype, repo-less local app, or non-promoted experiment, use the contained-harness route and write the contained artifact path.
- [ ] For contained-harness work, record the non-product-repo mutation decision.
- [ ] Record the closeout mode: `product promotion` or `local harness verified, not promoted`.
- [ ] For model qualification, pick a golden lane with `./ff5 lanes` and generate a lane plan with `./ff5 run-lane <lane-id> --model <model-id> --evidence-dir <dir> --dry-run`.
- [ ] For tiny-mechanical work: double-check against the top-of-Orchestrate routing gate and docs/FUGU_MODEL_ROUTING.md. Confirm Teach + emitted packet + verifier + discovery_evidence + qualified 9-12B model before proceeding.
- [ ] For repeatable Sonnet/control runs, add `--non-interactive --max-budget-usd <amount>` and confirm the dry-run uses Claude Code print mode without permission bypass.
- [ ] For cross-model replay, generate the matrix with `./ff5 benchmark-models --lanes <lane-ids> --models <model-ids> --evidence-root <dir> --dry-run`.
- [ ] After every model lane attempt, run `./ff5 validate-lane-result <evidence-dir> --lane <lane-id> --model <model-id>` before using the result in a scorecard or promotion decision.
- [ ] For AgentOS product work, run `product-readiness`; if dirty, run `product-stabilization`.
- [ ] If the first safe slice is unclear, run `product-checkpoint` then `product-owner-review`.
- [ ] Assign one lead agent from `Agents/agency-agents` before deep inspection.
- [ ] Write the evidence location for this session.

## 2. Recall

- [ ] Run `2_RECALL/memory-search` for prior decisions.
- [ ] Use `2_RECALL/memory-atlas` when memory-search returns too many loose notes.
- [ ] Use `2_RECALL/vault-qa` only when the question is answerable from the vault.
- [ ] For any packet with allowed_files (non-tiny or tiny-mechanical), populate discovery_evidence from memory-search before Build (required for small model routing per FUGU_MODEL_ROUTING.md).
- [ ] Mark stale or unverified memory as non-authoritative until checked against current files.

## 3. Research

- [ ] Run `3_RESEARCH/research` when prior art, file ownership, or behavior is unclear.
- [ ] Run `3_RESEARCH/verify-claim` before relying on best-practice, standard, or recommended claims (≥2 independent sources or the claim is PARTIALLY_VERIFIED, never authoritative).
- [ ] Use `3_RESEARCH/deep-research` when the topic is external (libraries, models, vendors) and needs a fan-out, adversarially-verified, cited report rather than repo reading.
- [ ] When preparing for small-model execution, capture discovery_evidence and ensure it is written into the task packet (see FUGU_MODEL_ROUTING.md for tiny-mechanical routing rules).
- [ ] Capture file paths, line numbers, command output, links, or screenshots as evidence.

## 4. Approach

- [ ] If the approach is not obvious, run `4_APPROACH/brainstorm`.
- [ ] If the decision is high-stakes or wide-open, run `4_APPROACH/gauntlet`.
- [ ] If feasibility or UX shape is uncertain, run `4_APPROACH/prototype`; capture the verdict and delete/contain throwaway files.
- [ ] Pick exactly one surviving approach before planning.

## 5. Plan

- [ ] Use `5_PLAN/mastermind` when task specs or agent directives are needed.
- [ ] Use `5_PLAN/planning-triage` before reading large planning inventories.
- [ ] Use `5_PLAN/planning-ingest` to index target-repo `.planning/` folders into the atlas (derived indexes only; originals untouched).
- [ ] Write the slice plan with `5_PLAN/plan`.
- [ ] Review the plan with `5_PLAN/plan-review`.
- [ ] Use `5_PLAN/verify-roadmap` when the roadmap depends on external tools, APIs, libraries, or brittle assumptions.
- [ ] Record dependency strategy: latest, stable pinned, compatibility pinned, or existing repo version.
- [ ] Write an acceptance proof table with command, runtime, screenshot, API, fixture, database, or review evidence for every requirement.
- [ ] Name the required proof artifacts from `artifact-schemas/` for every matching surface.
- [ ] Identify every applicable product-class gate before build.
- [ ] For math, simulation, estimator, audio, geospatial, procedural, or domain-claim tasks, document the supported model and simplification limits.
- [ ] Do not build until the plan verdict is proceed or explicitly accepted with caveats.

## 6. Build

- [ ] Use `6_BUILD/execute` and classify steps as Mechanical, Taste, or User-Challenge.
- [ ] Use `6_BUILD/tdd` when the observable contract is clear.
- [ ] Before any edit step for a packet with allowed_files, confirm discovery_evidence is present (mechanical gate; see grounding rules in FUGU_MODEL_ROUTING.md and small model tier). Re-apply the model routing gate.
- [ ] For tiny-mechanical packets, confirm capability_tier and that the model is qualified small (9-12B) per the extended decision tree (FUGU_MODEL_ROUTING.md). Use only the emitted .task-packet.json + verifier produced from Teach.
- [ ] Load only relevant `Tools/` skills:
  - [ ] `Tools/AgentOS/AI Inference` for RunPod, ComfyUI, ComfyUI, GPU, model endpoint, benchmark, or generated-video quality work.
  - [ ] `Tools/AgentOS/Frontend` for Next.js pages, Zustand, UI, visual design, or interaction state.
  - [ ] `Tools/AgentOS/Backend` for API/controller/schema/database work.
  - [ ] `Tools/Security` for auth, payments, secrets, uploads, webhooks, untrusted input, launch hardening, or suspicious regressions.
  - [ ] `Tools/Agentic OS/Skill Development` for skill authoring, sync, or audits.
  - [ ] `Tools/Workspace Organization` for parent-folder cleanup or migration scatter.
- [ ] Apply product-class gates before claiming implementation complete:
  - [ ] `3D interaction verification` for R3F, Three.js, canvas, raycasting, drag, hover, grid snapping, tiny targets, or 3D viewport work.
  - [ ] `mobile canvas/layout verification` for canvas, full-viewport UI, split 2D/3D tools, dense controls, or mobile-capable workflows.
  - [ ] `fixture ladder` for parsers, imports, uploads, logs, CAD/JSON, CSV, telemetry, screenshots, or user-provided files.
  - [ ] `Python/Node seam contract` for subprocesses, scripts, crawlers, generators, local model adapters, or CLI wrappers.
  - [ ] `realtime/multiclient gate` for WebSockets, realtime streams, multiplayer, live monitors, or collaborative cursors.
  - [ ] `security-sensitive execution gate` for shell, SQL, migration/reset, automation, scanners, prompt interpreters, markdown rendering, or captured logs/payloads.
  - [ ] `dual-view consistency gate` when two or more views mutate the same record or scene object.
  - [ ] `simulation simplification contract` for simulators, estimators, clustering, heat, power, economics, acoustic scoring, solar yield, geospatial checks, terrain, robotics, or procedural generation.
  - [ ] `audio/browser capability gate` for Web Audio, media playback, browser device APIs, or user-gesture-gated capabilities.
- [ ] For browser/UI/canvas/R3F/mobile/click-path proof, write `browser-validation.json` conforming to `artifact-schemas/browser-validation.schema.json`.
- [ ] For every selected product-class gate, write or update `gate-completion.json` conforming to `artifact-schemas/gate-completion.schema.json`.
- [ ] For Python/Node subprocesses, scripts, crawlers, generators, local model adapters, or CLI wrappers, write `python-node-seam-proof.json` conforming to `artifact-schemas/python-node-seam-proof.schema.json`.
- [ ] For any build, runtime, browser, audit, dependency, or review warning, write `warning-ledger.json` conforming to `artifact-schemas/warning-ledger.schema.json`.
- [ ] If the run was interrupted, compacted, killed, or resumed from artifacts, write `handoff-resume.json` conforming to `artifact-schemas/handoff-resume.schema.json`.
- [ ] Before claiming gate completion, run `node workflow/scripts/validate-evidence-artifacts.mjs <session-evidence-dir> --require <artifact-types>` from the FF5 repo root.

## 7. Review

- [ ] Run `7_REVIEW/code-review`.
- [ ] AgentOS slices touching shared stores, controllers/services, or GPU routing: run the `agentos-specialist` impact analysis and pin/resolve its `WALL.md` note (specialist gate, `workflow/REPO_OPERATIONS.md`).
- [ ] If a bug is unclear, use `7_REVIEW/evidence-collect` before patching.
- [ ] If a fix is owed, use `7_REVIEW/diagnose`.
- [ ] For UI work, run `7_REVIEW/frontend/bughunt-ui` or document why not applicable.
- [ ] For stateful UI, run `7_REVIEW/frontend/click-path-audit`.
- [ ] When the CEO wants to give point-and-click feedback on the running app, use `7_REVIEW/frontend/inspect` (in-browser annotations).
- [ ] For 2D/3D dual-view, persisted-scene, realtime, or drag/drop workflows, run click-path audit even if screenshots look correct.
- [ ] For non-trivial code or structural changes, run `/ponytail-review` on the diff (or key modified paths) to catch over-engineering and unnecessary complexity.
- [ ] For broad refactors, major cleanup, or repo-wide hygiene, run `/ponytail-audit`.
- [ ] Classify every warning as `blocker`, `accepted caveat`, or `deferred issue`.
- [ ] Verify `warning-ledger.json` exists when warnings were observed and every warning has an owner or next action.
- [ ] Resolve or explicitly defer every P0/P1 finding.

## 8. Deploy / Promote

- [ ] Run `8_DEPLOY/e2e-test` for product workflows with user journeys.
- [ ] Run `8_DEPLOY/promote` before declaring product-ready.
- [ ] For contained-harness work, record `local harness verified, not promoted` instead of running product promotion.
- [ ] Run the evidence validator with every required artifact type. If the session is blocked/deferred, rerun with `--allow-nonpass` and record the blocked/deferred result in handoff.
- [ ] Record whether closeout needs `11_CLOSE/mirror-status` or `11_CLOSE/mirror`.

## 9. Memory

- [ ] Use `9_MEMORY` only after facts are verified.
- [ ] When using small models, run memsearch/memory-search recall of relevant Teach/knowledge before Build (see FUGU_MODEL_ROUTING.md). The runner must surface the recall evidence into discovery_evidence in the packet.
- [ ] Write a `memory-receipt` identifying the verified facts, durable store, and persistence proof. Auto-memory or recall alone is not proof.

## 10. Knowledge

- [ ] After writing Teach, run the mechanical emitter: node workflow/scripts/emit-teach-contract.mjs <teach.md> <out> to produce the real .task-packet.json + verifier (see teach.md Step 6.5 and the concrete example in 10_KNOWLEDGE/examples/tiny-edit-teach.md).
- [ ] Use `10_KNOWLEDGE/learn` to turn source material, repeated behavior, or messy session evidence into a bounded learning packet.
- [ ] Use `10_KNOWLEDGE/feature-doc` for shipped user-facing features.
- [ ] Use `10_KNOWLEDGE/teach` for verified handbook material after the learning packet or completed work is proven; include literal validation, rollback, and a bounded Small-Model Task Packet.
- [ ] Use `10_KNOWLEDGE/kb-ingest` for durable research artifacts.

## 11. Close

- [ ] Run the relevant tests and record exact commands.
- [ ] Verify current files, not intent or memory.
- [ ] Verify every product-class gate identified in planning has evidence or an explicit deferred/blocker status.
- [ ] Verify every required artifact schema is represented by a current evidence file or explicitly marked not applicable with reason.
- [ ] Verify no unclassified warnings remain.
- [ ] Run `11_CLOSE/finish-branch` when closing a branch or PR.
- [ ] Run `11_CLOSE/mirror-status` and `11_CLOSE/mirror` when dev/prod surfaces should stay aligned.
- [ ] Run `11_CLOSE/handoff` before stopping or compacting.
- [ ] For a managed product session, obtain user acceptance only after the result is committed and its recorded remote ref equals the local HEAD.
- [ ] Run `workflow/scripts/close-slice.sh --source-repo <source-repo> --slice-id <id>` (pre-flight: prettier, PR merged, governance stages 1-10) before requesting close.
- [ ] Run `./ff5 worktrees close --target-repo <source-repo> --slice-id <id> --user-acceptance <reference> --confirm-teardown --json`; attach post-remove `worktree-closeout.md` evidence before marking Close complete.
- [ ] Final answer includes what changed, where it lives, what was verified, and what remains.
- [ ] **Gating verification (run these greps and record output in evidence):** `grep -i 'tiny-mechanical\|FUGU_MODEL_ROUTING\|capability_tier' workflow/SESSION_CHECKLIST.md workflow/WORKFLOW_SOP.md docs/FUGU_MODEL_ROUTING.md | cat`; confirm references to the decision tree, Teach emitter, discovery_evidence, and 9-12B handoff rules are present and explicit. If missing, strengthen before close.
