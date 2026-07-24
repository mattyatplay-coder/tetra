# Agentic Coding Workflow SOP

This SOP is the default path for a complete coding session. It is designed to prevent off-task work, invented facts, missing gates, and unreviewed implementation. Follow the numbered stages in order unless a decision rule explicitly routes elsewhere.

## Prime Directive

Every session must produce evidence before confidence. The agent may not claim completion until the current state proves every requested requirement through files, command output, tests, screenshots, review artifacts, or other authoritative evidence.

## Model Routing Gate — MANDATORY (FUGU_MODEL_ROUTING)

**Before any Recall, Research, or model choice, determine the correct model tier using the decision tree.**

- Read and follow **docs/FUGU_MODEL_ROUTING.md** (Q1-Q4 tree + small-open branch).
- If the task is purely mechanical/tiny-scope **AND** `capability_tier === "tiny-mechanical"` in the packet **AND** a pre-qualified 9-12B model exists for the lane:
  - Route exclusively to the qualified small model.
  - Require: pre-generated Teach (Small-Model Task Packet YAML + literal steps) → mechanical emission of `.task-packet.json` + verifier via `node workflow/scripts/emit-teach-contract.mjs`.
  - Require: `discovery_evidence` populated from `memory-search` (2_RECALL) or research before Build.
- High-stakes / wide-open / hard reasoning → Fable 5 class.
- Default / correctness / research / plan / review → strong model (never downgrade security work).
- **Never** send research, planning, review, architecture, or security work to a 9-12B small model.

Record the routing decision + justification in the evidence binder at the start of Orchestrate. Re-check before Build.

## The Spine

**Repo operations follow `workflow/REPO_OPERATIONS.md` (one trunk, disposable everything else).** GitHub `main` is the only truth; managed worktrees base off a freshly-fetched remote default (freshness gate); open `WALL.md` risk notes surface at session start and must be addressed or acknowledged before merging related work.

**Model tier decision (FUGU_MODEL_ROUTING.md) is required before or at step 1.** Follow the full Q1-Q4 + small-open branch for every session.

1. `1_ORCHESTRATE`: define the task, load context, check workspace safety, assign agents. Record the routing decision here with `1_ORCHESTRATE/advisor` (`./ff5 advise --slice-id <id>` writes `model-routing.json` into the binder).
2. `2_RECALL`: retrieve prior decisions and relevant memory without overloading context.
3. `3_RESEARCH`: inspect source, docs, vault notes, and external references only when needed.
4. `4_APPROACH`: choose the implementation approach. Prototype here when feasibility or UX is uncertain.
5. `5_PLAN`: write or validate the executable slice plan and kill criteria.
6. `6_BUILD`: execute only approved mechanical work, using domain tools when the task surface requires them.
7. `7_REVIEW`: run code review, bug diagnosis, UI bughunt, and evidence collection.
8. `8_DEPLOY`: run end-to-end validation, then either product promotion or contained-harness closeout.
9. `9_MEMORY`: consolidate durable learning only after verification.
10. `10_KNOWLEDGE`: turn evidence into learning packets, feature docs, teach/handbook material, and vault entries.
11. `11_CLOSE`: finish branch, mirror when required, handoff, prove managed-worktree closeout when applicable, and close the session.

## Small-Model Tier Routing (FUGU_MODEL_ROUTING)

**Follow the decision tree in docs/FUGU_MODEL_ROUTING.md.**  
For purely mechanical/tiny-scope work where `packet.capability_tier === "tiny-mechanical"` and a pre-qualified 9-12B small model is available, route only to that qualified small model **if and only if** you have:
- a pre-generated Teach with "Small-Model Task Packet" YAML + literal steps,
- the emitted `.task-packet.json` + verifier produced by the mechanical helper (`emit-teach-contract.mjs`),
- `discovery_evidence` populated from memory-search/research before any Build step.

See the full Q1-Q4 tree and "When to hand work to a qualified 9-12B" list in the "Small Model Tier + Routing (FUGU_MODEL_ROUTING)" section below. Never use small models for research, planning, review, architecture, or security-sensitive work.

## Non-Skippable Start

Use these before implementation:

1. `task-lifecycle`: create or refresh the evidence binder.
2. `workspace-health`: run read-only workspace radar for major work or session start.
3. `context-init`: use only when the repo or subproject lacks a trustworthy context file.
4. `product-readiness`: use for meaningful AgentOS product work.
5. `product-stabilization`: use when dev/prod worktrees are dirty.
6. `product-checkpoint` and `product-owner-review`: use before selecting a first slice from dirty product WIP.
7. Assign the specialist agent before deep work begins.

## Managed Product-Worktree Entry And Exit

For a product repository, the path passed to FF5 is the clean primary source
checkout, never the coding checkout. Before launch, run:

```bash
./ff5 worktrees intake --target-repo <source-repo> --json
```

If `uncompleted_tasks` is non-empty, present the list and obtain a user choice:
resume exactly one with `--resume <id> --user-decision <reference>`, or begin a
new slice with `--start-new --user-decision <reference>`. Do not decide on the
user's behalf. `./ff5 claude` reports the managed linked `target_repo`; all
product edits, tests, and session evidence must use that reported path rather
than the primary source checkout.

At Stage 11, no managed checkout may be removed because it is old or merely
clean. Require user acceptance after a commit exists and the recorded remote
ref equals the worktree HEAD, then run:

```bash
./ff5 worktrees close --target-repo <source-repo> --slice-id <id> \
  --user-acceptance "<user acceptance reference>" --confirm-teardown --json
```

The resulting `worktree-closeout.md` and governance binding are required
close-stage evidence. If any precondition fails, keep the worktree and report
the blocker; do not force-remove, merge, rebase, or recursively delete it.

## Contained Harness Route

Use this route when the task is a synthetic build, workflow trial, prototype, repo-less local app, or non-promoted evaluation. This route replaces product-repo gates that do not fit the task; it does not remove evidence requirements.

For model qualification, start with the golden lane runner:

```bash
./ff5 lanes
./ff5 run-lane <lane-id> --model <model-id> --evidence-dir <dir> --dry-run
./ff5 benchmark-models --lanes <lane-ids> --models <model-ids> --evidence-root <dir> --dry-run
```
For tiny-mechanical work (purely mechanical / tiny scope), route only to qualified small open models (9-12B) per the extended decision tree in docs/FUGU_MODEL_ROUTING.md; packets must declare capability_tier="tiny-mechanical", include discovery_evidence, and use a pre-generated Teach + executable .task-packet.json + verifier (see 10_KNOWLEDGE/teach + workflow/scripts/emit-teach-contract.mjs).

Before Build for any packet with allowed_files, ensure discovery_evidence is populated from 2_RECALL/memory-search (mechanically enforced in local-fileops-runner and ff5-runtime; also enforced for non-tiny packets that declare edits). See FUGU_MODEL_ROUTING.md for the full Q1-Q4 tree + small-open branch.

## Small Model Tier + Routing (FUGU_MODEL_ROUTING)

**The decision tree is in docs/FUGU_MODEL_ROUTING.md. Follow it.**

When to hand work to a qualified 9-12B small model (tiny-mechanical lane):
- The packet declares capability_tier === "tiny-mechanical"
- The task is purely mechanical / tiny scope (lookup, simple edit, existence check, narrow test, housekeeping, small UI tweak)
- A pre-generated Teach with Small-Model Task Packet YAML + literal steps exists
- The Teach has been turned into a schema-valid .task-packet.json + verifier by the mechanical emitter
- discovery_evidence (from memory-search or research) is populated
- The model is pre-qualified for the tiny-mechanical lane

Summary (Q1-Q4):
1. Model dictated by packet/lane/user? Use it.
2. Purely mechanical/tiny scope AND packet.capability_tier === "tiny-mechanical" AND small model (9-12B) is pre-qualified for tiny-mechanical? Route to qualified small open model. Must have pre-generated Teach + .task-packet.json + verifier + discovery_evidence from memory-search/research.
3. High-stakes / wide-open / hard reasoning? Use Fable 5 (or equivalent).
4. Otherwise (correctness, research, plan, review, etc.): strong default (Opus-class or equivalent). Never downgrade security/auth below that.

Key rules (enforced):
- Only "tiny-mechanical" packets for 9-12B small models.
- Pre-qualified via ff5 qualify-models / tiny lane scorecard.
- Always bounded by Teach contract + executable packet (allowed/forbidden, validation, success_criteria).
- discovery_evidence required before any Build/edit for packets with allowed_files.
- Positive/negative results feed the knowledge pipeline (autoresearch → Teach/Learn packets with content_hash).

See full tree and small-open branch in docs/FUGU_MODEL_ROUTING.md. Use only for bounded mechanical tasks. Never for research, architecture, protected surfaces, or wide scope.

**Gating check (run after edits to this SOP):**  
`grep -i 'tiny-mechanical\|FUGU_MODEL_ROUTING\|9-12B\|emit-teach-contract\|discovery_evidence' workflow/WORKFLOW_SOP.md workflow/SESSION_CHECKLIST.md docs/FUGU_MODEL_ROUTING.md | cat`

Live lane execution requires a resolved task packet conforming to `harness/task-packet.schema.json`.

Live lane execution requires a resolved task packet conforming to `harness/task-packet.schema.json`; globs, directory-only allowed paths, and empty forbidden-file lists are invalid.

Cross-model replay requires each completed matrix cell to write `model-scorecard.json` conforming to `harness/scorecard.schema.json`. Scores compare validation evidence, invented paths, ignored instructions, invalid edits, repair loops, time/token cost when available, and Teach artifact quality.

Before any model earns or keeps lane permission, validate the completed result:

```bash
./ff5 validate-lane-result <evidence-dir> --lane <lane-id> --model <model-id>
```

This gate is the promotion decision input. Passing tests without a valid scorecard is not enough; a model that invents paths, ignores instructions, edits forbidden files, or misses required artifacts fails the lane.

Required gates:

1. Write the contained app or artifact path before implementation.
2. State that product repos will not be mutated unless the user explicitly asks for product code work.
3. Record the dependency pinning decision: latest, stable pinned, compatibility pinned, or existing repo version.
4. Write an acceptance proof table before build. Every row needs a runtime, command, screenshot, API, fixture, database, or review proof source.
5. Run the product-class gates that match the task surface.
6. Write required proof artifacts under the session evidence folder using `artifact-schemas/` when the surface applies.
7. Classify warnings as `blocker`, `accepted caveat`, or `deferred issue` before claiming done.
8. Close with `local harness verified, not promoted`, local verification evidence, and a `10_KNOWLEDGE/learn` packet when the trial changes workflow behavior.

Do not run `product-readiness`, `mirror-status`, `mirror`, or `promote` unless the harness is intentionally being merged into a AgentOS product repo.

## Auto-Slice Entry

`1_ORCHESTRATE/auto-slice` is the main orchestrator, but it must not bypass preflight. If the user starts with auto-slice, the correct path is:

1. `task-lifecycle` opens the evidence binder.
2. `workspace-health` or product preflight determines whether work is safe.
3. Lead agent is assigned from `Agents/agency-agents`.
4. `auto-slice` runs the lifecycle chain: research, approach selection, plan, plan-review, execute, code-review, UI/review gates, then either product promote or contained-harness closeout, feature-doc or learn, and handoff.
5. Conditional `Tools/` skills are loaded only when the decision tree routes to them.

If `auto-slice` and a specialized tool disagree, the narrower safety gate wins. For example, ComfyUI work must run `comfy-port` before implementation; security-sensitive work must run `security-scan`; roadmap-dependent work must run `verify-roadmap`.

## Decision Tree

```mermaid
flowchart TD
  A["User asks for coding/product work"] --> AH{"Synthetic build, workflow trial, prototype, or repo-less local app?"}
  AH -- "Yes" --> CH["contained-harness route (Orchestrate)"]
  AH -- "No" --> A1{"Explicit auto-slice?"}
  CH --> E
  A1 -- "Yes" --> B["1_ORCHESTRATE/task-lifecycle before auto-slice"]
  A1 -- "No" --> B
  B --> C{"Known repo and clean enough?"}
  C -- "No or uncertain" --> D["workspace-health + product-readiness/stabilization"]
  C -- "Yes" --> E["2_RECALL/memory-search"]
  D --> E
  E --> F{"Prior art or requirements unclear?"}
  F -- "Yes" --> G["3_RESEARCH/research or vault-qa"]
  F -- "Claim needs proof" --> H["3_RESEARCH/verify-claim"]
  F -- "No" --> I{"Approach obvious?"}
  G --> I
  H --> I
  I -- "Auto-slice active" --> AS["1_ORCHESTRATE/auto-slice drives lifecycle with gates"]
  AS --> J
  I -- "No" --> J["4_APPROACH/brainstorm"]
  I -- "Hard/high-stakes" --> K["4_APPROACH/gauntlet"]
  I -- "Feasibility/UX uncertain" --> L["4_APPROACH/prototype"]
  I -- "Yes" --> M["5_PLAN/plan"]
  J --> M
  K --> M
  L --> M
  M --> N["5_PLAN/plan-review"]
  N --> O{"Roadmap/build assumptions external or brittle?"}
  O -- "Yes" --> P["5_PLAN/verify-roadmap"]
  O -- "No" --> GP{"Product-class gates required?"}
  P --> GP
  GP -- "Yes" --> GATES["Apply evidence gates before execute"]
  GP -- "No" --> Q["6_BUILD/execute"]
  GATES --> Q
  Q --> R{"Domain-specific surface?"}
  R -- "AgentOS AI/GPU" --> S["Tools/AgentOS/AI Inference"]
  R -- "Frontend/UI/store" --> T["Tools/AgentOS/Frontend + 7_REVIEW/frontend"]
  R -- "Backend/API" --> U["Tools/AgentOS/Backend"]
  R -- "Security-sensitive" --> V["Tools/Security/security-scan"]
  R -- "Skill/framework work" --> W["Tools/Agentic OS/Skill Development"]
  R -- "No" --> X["7_REVIEW/code-review"]
  S --> X
  T --> X
  U --> X
  V --> X
  W --> X
  X --> Y{"Bug or uncertainty found?"}
  Y -- "Yes" --> Z["diagnose or evidence-collect, then return to execute"]
  Y -- "No" --> AD{"Contained harness scope?"}
  Z --> Q
  AD -- "Yes" --> CHC["local harness verified, not promoted (Deploy)"]
  AD -- "No" --> AA["8_DEPLOY/e2e-test + promote"]
  CHC --> AB
  AA --> AB["10_KNOWLEDGE/learn if pattern is reusable + feature-doc + teach"]
  AB --> AC["11_CLOSE/mirror-status if needed + finish-branch + handoff"]
```

After the main review gate (`code-review`), run `/ponytail-review` on non-trivial changes (or `/ponytail-audit` for structural work) as the minimality counterpart.

## Agent Assignment Rules

Assign one lead agent before substantive work. Use additional reviewers only at review gates.

The files under `Agents/agency-agents/` are persona prompts, not registered Agent-tool subagent types: read the file and adopt the role for the session, or embed its content in a `general-purpose` subagent prompt. Do not call `Agent(subagent_type: "<agency-agent-name>")` — no such types are registered.

| Task shape | Lead agent | Required skills |
|---|---|---|
| Unknown codebase or broad architecture | `engineering/engineering-codebase-onboarding-engineer.md` or `engineering/engineering-software-architect.md` | `context-init`, `research`, `plan` |
| Minimal scoped implementation | `engineering/engineering-minimal-change-engineer.md` | `plan`, `execute`, `code-review`, `/ponytail-review` |
| Backend/API/database | `engineering/engineering-backend-architect.md` | `backend-controller`, `tdd`, `code-review` |
| Frontend/UI/store | `engineering/engineering-frontend-developer.md` plus `design/design-ui-designer.md` when visual decisions matter | `frontend-page`, `zustand-store`, `ui-ux-pro-max`, `bughunt-ui`, `click-path-audit` |
| AI/GPU/model integration | `engineering/engineering-ai-engineer.md` | `comfy-port`, `gpu-handler`, `runpod`, `benchmark-discipline`, `vb-motion-quality` |
| Security-sensitive work | `security/security-appsec-engineer.md` or `security/security-architect.md` | `security-scan`, `verify-claim`, `code-review` |
| Test strategy and validation | `testing/testing-api-tester.md`, `testing/testing-performance-benchmarker.md`, or `testing/testing-reality-checker.md` | `tdd`, `e2e-test`, `promote` |
| Product discovery or prioritization | `product/product-manager.md` | `product-readiness`, `research`, `brainstorm`, `plan` |
| Workflow/skill/framework work | `specialized/specialized-workflow-architect.md` or `specialized/specialized-mcp-builder.md` | `skill-master`, `write-skill`, `audit-skill`, `task-lifecycle` |

## Tool Routing

Use `Tools/AgentOS/AI Inference` when the task mentions RunPod, ComfyUI, ComfyUI, GPU handlers, model endpoints, workflow ports, generated video quality, benchmarking, or worker deployment. RunPod skill boundaries: `runpod` = toolkit images and endpoint setup; `runpod-deployment` = vLLM/pod sizing, scale-to-zero, cost; `runpodctl` = raw CLI reference only.

Use `Tools/Security/security-scan` before launch, after auth/payment/secrets/file-upload/webhook changes, when a regression smells security-related, or when a new endpoint accepts untrusted input.

Use `Tools/Agentic OS/Skill Development` when adding, editing, syncing, or auditing skills. Run `audit-skill` after every skill edit.

Use `/ponytail-review` after implementation (or on a diff) when you want a structured check for over-engineering, YAGNI, hand-rolled stdlib, or unnecessary abstraction. Use `/ponytail-audit` for periodic or large-scale structural reviews of the repo (or a subtree). These are the minimality/complexity counterparts to `code-review`.

Use `Tools/AgentOS/Frontend` when touching Next.js pages, Zustand stores, UI/UX behavior, visual layout, or interaction state.

Use `Tools/AgentOS/Backend` when adding API endpoints, controllers, Zod schemas, Prisma/database paths, or route middleware.

## Product-Class Evidence Gates

Apply every gate that matches the task surface. These gates are required before implementation claims or completion claims; skipping one requires an explicit evidence-backed reason.

| Surface | Required gate |
|---|---|
| R3F, Three.js, canvas, 3D viewport, raycasting, drag, hover, grid snapping, or tiny targets | `3D interaction verification`: desktop and mobile screenshots, screenshot crop pixel proof, real or credible pointer interaction proof, console error triage, and a fallback note when direct WebGL pixel reads are misleading. |
| Canvas, full-viewport UI, split 2D/3D tools, dense controls, or mobile-capable user workflows | `mobile canvas/layout verification`: record viewport size, canvas size, scroll width, overflow status, and whether controls remain usable. |
| Parsers, imports, uploads, logs, CAD/JSON, CSV, telemetry, screenshots, or user-provided files | `fixture ladder`: valid, empty, malformed, large, edge-case, and sensitive-data fixtures as applicable. |
| Python services, Node subprocesses, scripts, crawlers, generators, local model adapters, or CLI wrappers | `Python/Node seam contract`: input schema, output schema, timeout, cwd/path policy, stderr handling, bad-input behavior, and serialization proof. |
| WebSockets, realtime streams, multiplayer, live monitors, or collaborative cursors | `realtime/multiclient gate`: two-client proof, reconnect behavior, ordering guarantees, server cleanup, and persistence check when state is stored. |
| Shell execution, SQL execution, database reset/migration wrappers, browser automation runners, network scanners, prompt interpreters, markdown rendering, or captured logs/payloads | `security-sensitive execution gate`: threat model, fail-closed default, sandbox or read-only policy, redaction, blocked-dangerous-input proof, and security-scan decision. |
| Two or more views mutate the same record, such as 2D editor plus 3D scene, table plus timeline, board plus gantt, or persisted object plus visual mesh | `dual-view consistency gate`: click-path audit verifies both surfaces stay synchronized and persistence survives reload. |
| Simulators, estimators, clustering, heat, power, economics, acoustic scoring, solar yield, geospatial checks, terrain, robotics, or procedural generation | `simulation simplification contract`: supported model, deterministic fixtures, expected numeric output, tolerance, seed policy when relevant, and limits of the toy/domain model. |
| Web Audio, media playback, browser device APIs, or user-gesture-gated capabilities | `audio/browser capability gate`: user gesture unlock proof, browser compatibility caveats, machine-readable state evidence, and non-screenshot verification. |

## Required Artifact Schemas

Use these schemas whenever the matching surface applies. Store artifacts inside the session evidence folder and reference them from the acceptance proof table, verification report, and handoff.

| Artifact | Required when | Schema |
|---|---|---|
| Browser validation | UI, browser, canvas, R3F, mobile layout, click-path, or screenshot proof is used. | `artifact-schemas/browser-validation.schema.json` |
| Warning ledger | Any build, runtime, browser, audit, dependency, or review warning exists. Empty ledgers are allowed only when the run explicitly observed no warnings. | `artifact-schemas/warning-ledger.schema.json` |
| Python/Node seam proof | Node invokes Python, subprocesses, scripts, local model adapters, crawlers, generators, or CLI wrappers. | `artifact-schemas/python-node-seam-proof.schema.json` |
| Gate completion | Every product-class gate selected in planning. One artifact may cover multiple gates only if each gate has its own evidence row. | `artifact-schemas/gate-completion.schema.json` |
| Handoff resume | The run was interrupted, compacted, killed, paused, or resumed from saved artifacts before completion. | `artifact-schemas/handoff-resume.schema.json` |

Validate the evidence folder before closeout:

```bash
node workflow/scripts/validate-evidence-artifacts.mjs <session-evidence-dir> --require gate-completion
```

Add every matching artifact type to `--require`, comma-separated. Use `all` only when every schema-backed artifact type is required:

```bash
node workflow/scripts/validate-evidence-artifacts.mjs <session-evidence-dir> --require browser-validation,warning-ledger,python-node-seam-proof,gate-completion,handoff-resume
```

The validator fails when required artifacts are missing, schemas are invalid, artifact status is not `PASS`, selected gates have no evidence rows, browser validation reports app-origin errors, warning blockers are unresolved, or Python/Node seam cases lack bad-input coverage. Use `--allow-nonpass` only for blocked/deferred handoffs where the goal is to prove artifact shape, not to pass the gate.

Do not mark a gate complete from prose alone when a matching schema exists. Prose can summarize the artifact; it cannot replace it or the validator result.

## Warning Classification

Every warning found during build, runtime, audit, browser validation, or review must be classified before closeout.

| Class | Meaning | Closeout rule |
|---|---|---|
| `blocker` | Can invalidate correctness, safety, data integrity, build output, runtime behavior, or user trust. | Fix before done or mark blocked. |
| `accepted caveat` | Known limitation that does not invalidate the current local scope and has evidence explaining why. | Document in verification and handoff. |
| `deferred issue` | Real issue outside current scope with a clear owner or next task. | Record exact follow-up and evidence. |

Do not treat a passing build as clean if warnings remain unclassified. If any warning is present, write a warning ledger that conforms to `artifact-schemas/warning-ledger.schema.json`.

## Fail-Closed Triggers

Stop before implementation and run security or destructive-operation design when the task involves:

1. User-authored shell, Python, SQL, browser automation, or scripts.
2. Database reset, migration, seeding, destructive DDL/DML, or external command wrappers.
3. Network scanning, local system log capture, telemetry upload, or sensitive location data.
4. Capturing request payloads, screenshots, headers, logs, secrets, or environment variables.
5. Rendering untrusted markdown/HTML or interpreting user prompts as executable scene/script/database instructions.

The default implementation for these tasks is mock, read-only, sandboxed, or disabled until the plan proves otherwise.

## Anti-Hallucination Invariants

1. Never invent files, routes, commands, agents, models, or implementation state. Recall is not verification: a memory note, a vault page, or your own earlier output in this session is an unverified claim, not evidence. Facts decay — something true when recorded may be false now.
2. Every plan step must name concrete files or discovery tasks.
3. Every external best-practice claim goes through `verify-claim` unless it is clearly general background and not used as a build premise.
4. Every roadmap with third-party tools or brittle assumptions goes through `verify-roadmap` before build.
5. Every domain tool is conditional. Do not load RunPod, security, frontend, backend, or skill-authoring tools unless the task surface calls for them.
6. Every review finding needs a file/line or command-output citation.
7. Every "done" claim needs verification evidence from the current state.
8. Every claim about environment or third-party state — CI health, billing, deploy status, endpoint/service availability, another repo's or branch's condition — is re-verified **this session** before it enters an outward or durable artifact (PR body, commit message, issue, doc, feature-doc, Teach, handoff, ledger). One command is enough: `gh run list`, `gh pr checks`, a curl, a status query. If it cannot be verified, either omit it or state its provenance and age inline ("per an unverified 2026-07-04 note"). This applies regardless of how incidental the claim seems — a false caveat in a PR body tells a reviewer to disregard real results.

## Completion Gate

The session is not complete until all of these are true:

1. `task-lifecycle` evidence binder is complete for the session scope.
2. Plan tasks are either completed, explicitly deferred, or marked blocked with evidence.
3. Code or artifact changes are verified by the narrowest meaningful tests.
4. `code-review` or equivalent review has no unresolved P0/P1 findings.
5. Non-trivial changes have been reviewed with `/ponytail-review` (or `/ponytail-audit` for structural work) and any findings are addressed or explicitly accepted.
6. UI work has `bughunt-ui` or a documented reason it was not applicable.
7. Security-sensitive work has `security-scan` or a documented reason it was not applicable.
8. Product-ready work has `e2e-test` and `promote` evidence; contained-harness work has `local harness verified, not promoted` evidence and must not enter promote unless explicitly merged into a product repo.
9. All applicable product-class evidence gates are complete or explicitly deferred with evidence, including `gate-completion` artifacts where required.
10. `node workflow/scripts/validate-evidence-artifacts.mjs <session-evidence-dir> --require <artifact-types>` passes for every schema-backed artifact required by the selected gates, or is rerun with `--allow-nonpass` only when closing as blocked/deferred.
11. All warnings are classified as `blocker`, `accepted caveat`, or `deferred issue`.
12. Durable documentation is written with `feature-doc`, `teach`, or `kb-ingest` when the work changes user-facing behavior or reusable knowledge.
13. `handoff` records what changed, what was validated, what remains, and where to resume.
14. Managed product sessions have user acceptance, pushed-head, post-remove `worktree-closeout`, and closed-registry proof before their close stage may pass.
15. **CEO-testable definition of done:** product work is not complete until it is running and testable by the CEO on the localhost:3000 dev server with only UI/UX tweaks expected to remain. FF5/contained work is not complete until the CEO can run the demonstrating command or open the artifact. "Implemented but unverified" is never complete.
16. **No silent mid-flight:** at session end every touched slice is either complete, explicitly blocked with evidence, or parked via `./ff5 park <slice-id> --reason "<why>"`. A slice left `in_progress` with no handoff note is a governance failure — the open-work radar will surface it next session.

## Handbook Rule

Use `10_KNOWLEDGE/learn` first when the material is raw, messy, partially proven, or needs routing. Use `10_KNOWLEDGE/teach` after the work or Learn packet is verified and should become handbook-style procedure. Use `2_RECALL/memory-search` and `2_RECALL/memory-atlas` for recall, and the `9_MEMORY` trio for consolidation — boundaries: `memory` = read-side MCP graph ops (search/recall/load); `memory-integration` = episodic conversation-recall bridge; `memory-fabric` = graph orchestration (entity extraction, dedup). None of them are proof by themselves. Proof still comes from current files, tests, logs, screenshots, and review artifacts.
