# Workflow Skill Placement Index

This workflow is split into numbered lifecycle stages plus domain-specific tool shelves. A skill belongs in a numbered stage when every serious coding session may need that gate. A skill belongs under `Tools/` when it should be pulled only for a specific domain or implementation surface.

**Layout note (2026):** The source has been lightened. Simple skills are now `phase/skill.md` (no per-skill subdir). Skills with extra files (references/, etc.) keep `phase/skill/SKILL.md`. The manifest and audit support both. Documented locations use the logical `stage/skill` slug.

## Universal Lifecycle Additions

| Skill | Canonical location | Why it belongs there |
|---|---|---|
| `task-lifecycle` | `1_ORCHESTRATE/task-lifecycle` | Full-session evidence binder. This is the top-level guard that proves recall, planning, review, verification, and handoff happened before user review. |
| `workspace-health` | `1_ORCHESTRATE/workspace-health` | Session-start radar for repo health, stale docs, hook wiring, git state, and duplicated secret files. |
| `cross-conversation-project-manager` | `1_ORCHESTRATE/cross-conversation-project-manager` | Multi-day project continuity and status tracking before a slice starts. |
| `product-readiness` | `1_ORCHESTRATE/product-readiness` | Product-work preflight before selecting a safe slice. |
| `product-stabilization` | `1_ORCHESTRATE/product-stabilization` | Dirty-tree go/no-go gate before implementation. |
| `product-checkpoint` | `1_ORCHESTRATE/product-checkpoint` | Non-destructive checkpoint package before choosing the first product slice. |
| `product-owner-review` | `1_ORCHESTRATE/product-owner-review` | Owner decision lanes for checkpointed WIP before code edits. |
| `prototype` | `4_APPROACH/prototype` | Prototype is an approach-validation gate, not a final plan. Use it before committing to a slice plan when feasibility or UX shape is uncertain. |
| `mastermind` | `5_PLAN/mastermind` | Converts intent into task specs and LLM-agent directives. |
| `planning-triage` | `5_PLAN/planning-triage` | Triage existing planning inventory before raw-doc reading or final plan writing. |
| `verify-roadmap` | `5_PLAN/verify-roadmap` | Adversarial fact-check after a roadmap exists and before build starts. |
| `learn` | `10_KNOWLEDGE/learn` | Converts raw source material, repeated behavior, or messy session evidence into a bounded learning packet before Teach, memory, workflow SOP, or write-skill. |

## Required Evidence Gates

These are not separate skills yet. They are checklist gates enforced by `WORKFLOW_SOP.md`, `SESSION_CHECKLIST.md`, the proof schemas under `artifact-schemas/`, and `scripts/validate-evidence-artifacts.mjs`. Promote one into a skill only after it becomes a repeated, stable workflow with a clear trigger and recipe.

| Gate | Trigger | Required artifact |
|---|---|---|
| `contained-harness` | Synthetic builds, workflow trials, prototypes, repo-less local apps, and non-promoted experiments. | `gate-completion` with closeout mode `local_harness_verified_not_promoted`. |
| `3D interaction verification` | R3F, Three.js, canvas, raycasting, drag, hover, grid snapping, tiny targets, or 3D viewport work. | `browser-validation` plus `gate-completion`. |
| `mobile canvas/layout verification` | Canvas, full-viewport UI, split 2D/3D tools, dense controls, or mobile-capable workflows. | `browser-validation` plus `gate-completion`. |
| `fixture ladder` | Parsers, imports, uploads, logs, CAD/JSON, CSV, telemetry, screenshots, or user-provided files. | `gate-completion` with fixture rows. |
| `Python/Node seam contract` | Subprocesses, scripts, crawlers, generators, local model adapters, or CLI wrappers. | `python-node-seam-proof` plus `gate-completion`. |
| `realtime/multiclient gate` | WebSockets, realtime streams, multiplayer, live monitors, or collaborative cursors. | `gate-completion` with two-client evidence rows. |
| `security-sensitive execution gate` | Shell, SQL, migration/reset, automation, scanners, prompt interpreters, markdown rendering, or captured logs/payloads. | `gate-completion` with threat-model and blocked-dangerous-input evidence. |
| `dual-view consistency gate` | Two or more views mutate the same record or scene object. | `browser-validation` plus `gate-completion`. |
| `simulation simplification contract` | Simulators, estimators, clustering, heat, power, economics, acoustic scoring, solar yield, geospatial checks, terrain, robotics, or procedural generation. | `gate-completion` with deterministic fixture and tolerance rows. |
| `audio/browser capability gate` | Web Audio, media playback, browser device APIs, or user-gesture-gated capabilities. | `browser-validation` or `gate-completion` with non-screenshot state evidence. |
| `warning classification` | Any build, runtime, audit, browser, or review warning. | `warning-ledger`. |

## Artifact Schema Shelf

| Schema | Purpose |
|---|---|
| `artifact-schemas/browser-validation.schema.json` | Structured browser, viewport, screenshot, console, action, and API evidence. |
| `artifact-schemas/warning-ledger.schema.json` | Structured warning classification with owner/status/next action. |
| `artifact-schemas/python-node-seam-proof.schema.json` | Structured subprocess, timeout, cwd/path, stdin/stdout/stderr, bad-input, and serialization evidence. |
| `artifact-schemas/gate-completion.schema.json` | Structured status rows for every selected product-class gate. |

Validate schema-backed evidence from the workflow folder before closeout:

```bash
node scripts/validate-evidence-artifacts.mjs <session-evidence-dir> --require <artifact-types>
```

## Tool Shelves

| Tool shelf | Skills |
|---|---|
| `Tools/AgentOS/AI Inference` | `comfy-port`, `runpod`, `runpod-deployment`, `runpodctl`, `gpu-handler`, `benchmark-discipline`, `vb-motion-quality` |
| `Tools/AgentOS/Core` | `agentos-specialist`, `expertise` |
| `Tools/AgentOS/Backend` | `backend-controller` |
| `Tools/AgentOS/Frontend` | `frontend-page`, `zustand-store`, `ui-ux-pro-max` |
| `Tools/Security` | `security-scan` |
| `Tools/Agentic OS/Skill Development` | `skill-master`, `write-skill`, `audit-skill` |
| `Tools/Workspace Organization` | `triage-parent` |

## Placement Rules

1. Put a skill in a numbered stage only when it changes the default lifecycle.
2. Put a skill in `Tools/` when it is conditional on the task surface.
3. Do not duplicate a skill in multiple numbered stages. The SOP should route to one canonical location.
4. Use `learn` before `teach` when the material is not yet a verified manual.
5. If a tool skill becomes mandatory for every session, promote it into the numbered lifecycle and update `WORKFLOW_SOP.md`.
6. If a stage needs a specialist, assign the agent before reading or editing task files.
7. Product-class evidence gates stay as checklist gates until repeated use proves they need standalone skills, but their proof must use the artifact schema shelf whenever a matching schema exists.
