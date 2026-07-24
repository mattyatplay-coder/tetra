# AgenticOS Reference Inventory

Date: 2026-07-01

Scope scanned:

- `/Users/you/Claude_Fable_5/FuguFable5`
- `/Users/you/Claude_Fable_5/claude`
- `/Users/you/Claude_Fable_5/agentic-os-review`
- `/Volumes/Samsung.SSD.990.PRO.2TB/AgentOS Backups/Workspace`
- `/Volumes/Samsung.SSD.990.PRO.2TB/agentos_docs/agentos-docs`

This inventory separates confirmed live FF5 dependencies from older source-review influences and local archive material. Presence in this list does not mean the resource is currently active in runtime.

## Core Repos And Workspaces

| Resource | Type | Evidence anchor | How it influenced FF5 | Status |
|---|---|---|---|---|
| `FuguFable5` | Runtime distribution repo | `README.md`, `framework.lock.json`, `configs/`, `harness/`, `workflow/` | Owns launcher, route policy, golden lanes, evidence validators, Teach/Learn workflow, local-model scorecards, MCP bridge. | Live |
| `mattyatplay-coder/agentic-os-framework` | Upstream reusable kernel | `framework.lock.json` | Pinned upstream framework kernel mounted/generated at `.framework`; FF5 keeps runtime-specific policy. | Live dependency |
| `Claude_Fable_5/claude` | Legacy/current framework workspace | `/Users/you/Claude_Fable_5/claude/CLAUDE.md` | Source for legacy routing, Claude Code/OpenCode setup, system prompts, hooks, memory bootstrap, OKF references, GStack text. | Source workspace |
| `agentic-os-review` | Outside-review snapshot and evidence pack | `/Users/you/Claude_Fable_5/agentic-os-review` | Review-panel evidence, S26/S27/S29/S30 plans, reviewer questions, Fugu/Fable readiness artifacts. | Reference/evidence |
| Workspace archive | Old AgentOS/AgentOS/MCP archive | `/Volumes/Samsung.SSD.990.PRO.2TB/AgentOS Backups/Workspace` | Source reviews, old agent OS decisions, MCP servers, Obsidian/vault patterns, agency agents, claudekit skills, taches resources. | Archive |
| `agentos-docs` | Product docs/vault archive | `/Volumes/Samsung.SSD.990.PRO.2TB/agentos_docs/agentos-docs` | AgentOS workflow docs, superpowers plans/specs, model-testing notes, Obsidian/vault patterns, product proof expectations. | Archive/reference |

## External And Source-Review Influences

| Resource | Type | Local evidence found | Adopted idea | Runtime status |
|---|---|---|---|---|
| Google Co-Scientist | Research/orchestration pattern | `/Users/you/Claude_Fable_5/claude/AGENTS.md` describes `/gauntlet` as "Co-Scientist-style" | Diverse approaches, critique, pairwise/Elo-style debate, evolution loop for hard decisions. | Concept implemented as `gauntlet` workflow, not Google runtime |
| SakanaAI Fugu | Model-routing/evolution inspiration | `configs/routes/routes.json` has `not_sakana_fugu_runtime: true`; S27 plans in `agentic-os-review` | Fugu is treated as an evidence-gated proposal layer, not a live router. | Concept/reference only |
| Claude Fable 5 / Fable protocol | Naming, route experiments, system prompt | `.claude/system_prompts/fable-5.md`, S26/S29/S30 artifacts, `fable5-cli.sh` | Inspired route-truth, mini-BFCL, Fable protocol, and later FF5 naming. | Legacy/evidence; not trusted as general coding model |
| Google Open Knowledge Format / OKF | Memory schema/reference discipline | `.claude/agentic-os/okf/`, `.claude/scripts/agentic-os-okf-validate.js`, S56 plan | Source/evidence refs, concept profile, missing-reference validation, memory hardening. | Live in legacy memory workflow; FF5 has OKF-style lane names and evidence discipline |
| DietrichGebert/ponytail | Minimality/YAGNI ladder | No checked-in repo URL or local clone found; local hits are mostly false positives. Related local concept: `.claude/agentic-os/okf/examples/minimum-change-teach-concept.md` and YAGNI checks in claudekit skills. | "Does this need to exist?" ladder: reuse codebase, stdlib, platform, dependency, one-line, then minimal implementation. | User-provided conceptual influence; should be explicitly captured if we want it canonical |
| Karpathy/autoresearch | Autonomous loop and experiment ledger | Workspace source reviews: `docs/agent-os/research/source-reviews/karpathy-autoresearch.md`; sources list marks it reviewed/adapted | Append-only TSV experiment ledger, metric-driven keep/revert loops, fixed budget, kill switch. | Partially adopted; loop runner deferred |
| Karpathy KB / Obsidian-style wiki | Long-term knowledge workflow | `AGENTS.md` mentions "Karpathy KB loop"; Workspace/agentos docs describe Obsidian vault memory | Durable vault notes, raw/index/summaries, source-backed KB loop, post-work knowledge capture. | Active as workflow pattern |
| LearningCircuit/local-deep-research | Research-loop archetype | Workspace source review references | Saturation-driven research loop for open-ended questions without scalar metric. | Recorded as optional archetype |
| Matt Pocock skills | Skill design/reference | Workspace `docs/agent-os/research/sources.md` marks `mattpocock/skills` reviewed; `research` skill cites `mattpocock/skills grill-with-docs` | Pre-build alignment, doc-grounded skill patterns. | Source-review influence |
| addyosmani/agent-skills | Agent/skill source review | Workspace `docs/agent-os/research/sources.md` | Skill/agent packaging ideas. | Source-review influence |
| thedotmack/claude-mem | Memory source review | Workspace `docs/agent-os/research/sources.md` | Claude memory and recall ideas. | Source-review influence |
| ruvnet/ruflo | Source review | Workspace `docs/agent-os/research/sources.md` | Workflow/agent reference material. | Source-review influence |
| mrgoonie/claudekit-skills | Skill packaging source | Workspace source review and `agentos-production/claudekit-skills` | Curated skills, plugin/marketplace packaging, YAGNI code-review checks. | Archived/reference; some patterns imported conceptually |
| affaan-m/everything-claude-code | Claude Code source review | Workspace `docs/agent-os/research/sources.md` | Claude Code setup and resource inventory ideas. | Source-review influence |
| taches-cc-resources | Claude Code/MCP resource shelf | Workspace `mcp-servers/taches-cc-resources` and `agentos/taches-cc-resources` | Planning workflows and MCP-server creation references. | Archive/reference |
| Garry Tan GStack | Command/skill surface inspiration | `/Users/you/Claude_Fable_5/claude/CLAUDE.md` GStack section | Large slash-command skill surface: browse, review, ship, benchmark, guard, learn, etc. | Text reference; not confirmed installed as FF5 runtime |
| Superpowers | Planning/execution skill patterns | `agentos-docs/archive/superpowers`, workflow skills mention superpowers-style plan/brainstorm; current Codex skill list includes superpowers | Writing plans, executing plans, verification before completion, TDD, finishing branches. | Active in current assistant environment; archived product docs exist |

## Live FF5 Models And Routes

Source: `configs/models/models.json` and `configs/routes/routes.json`.

| Model id | Label | Provider/runtime kind | Intended FF5 role |
|---|---|---|---|
| `qwen3-coder-30b` | Qwen3 Coder 30B | Cloud or local proxy | Primary scoped coding route and autonomous full-stack candidate, route-health required |
| `claude-sonnet` | Claude Sonnet | Claude Code CLI | Supervised coding baseline and high-capability lane runner |
| `glm-5.2` | GLM-5.2 | Cloud | Architecture and deep review |
| `nemotron-3-ultra` | Nemotron 3 Ultra | Cloud | Triage and summary review |
| `gemma-fable5-q6` | Gemma 4 12B Agentic Fable5 Q6 | Local llama.cpp/Ollama via `ollama-fileops`, runtime `gemma4-v2-q6-k-ctx8192:latest` | Bounded UI/docs/housekeeping lane candidate |
| `ornith-1.0-9b-q6` | Ornith 1.0 9B Q6 | Local llama.cpp/Ollama via `ollama-fileops`, runtime `ornith-1.0-9b-q6-k:latest` | Bounded exact-edit and focused-test lane candidate |

Route classes currently configured:

- `default_scoped_coding` -> Qwen3 Coder 30B
- `sonnet_scoped_coding` -> Claude Sonnet
- `architecture_or_deep_review` -> GLM-5.2
- `triage_summary_small_review` -> Nemotron 3 Ultra
- `repo_housekeeping_minimality_okf` -> Gemma
- `component_style_scaffolded_browser` -> Gemma
- `browser_ui_control_scaffolded` -> Gemma
- `focused_regression_test` -> Ornith
- `real_model_registry_edit` -> Ornith
- `simple_backend_api_change` -> Ornith
- `autonomous_full_stack` -> Qwen, explicitly not delegated to local subagents without new evidence

## Model And Serving Tools

| Tool/resource | Evidence anchor | Use in FF5/AgenticOS |
|---|---|---|
| Claude Code CLI | `configs/services/services.json`, `CLAUDE.md`, `start.sh` | Main supervised coding runner and route target. |
| OpenCode | `configs/services/services.json`, legacy S47/OpenCode parity plans | Parity target and alternative coding shell; not the current default. |
| LiteLLM | `configs/services/services.json`, legacy `start.sh`, `CLAUDE.md` | Local proxy / alias routing layer in legacy Claude Fable workspace. |
| OpenRouter | Legacy `CLAUDE.md` and memory records | Fallback/provider routing pattern used in earlier setup. |
| RunPod Blackwell/serverless | Legacy `CLAUDE.md`, route evidence, many AgentOS docs | Earlier cloud model/GPU route; currently out of scope for local FF5 readiness. |
| llama.cpp | `configs/README.md`, model config provider kind | Local model serving target for small models. |
| Ollama | `configs/services/services.json`, `ollama-fileops` runner | Current local model execution interface for Gemma/Ornith file-ops runs. |
| Playwright | Browser proof runner, `browser-validation` schema | Browser/screenshot proof for UI and protected-route lanes. |

## MCPs And Tool Servers

### Live FF5 MCP

| MCP/tool | Evidence anchor | Use |
|---|---|---|
| `ff5 mcp-server` / `fugufable5` | `README.md`, `configs/claude-desktop/ff5-mcp.example.json`, `workflow/scripts/ff5-mcp-server.mjs` | Guarded Claude Desktop bridge for doctor checks, route/lane inspection, dry-run/live lane execution, lane validation, product-loop validation, qualification aggregation, and guardrail canaries. |

### Archived/Reference MCPs

Found under `/Volumes/Samsung.SSD.990.PRO.2TB/AgentOS Backups/Workspace/mcp-servers`:

- `gsd-mcp-server`
- `FileSystem-MCP-for-GPT`
- `comfyui-mcp`
- `fal-mcp-server`
- `mcp-fal`
- `ffmpeg-mcp`
- `figma-mcp`
- `replit-mcp`
- `ui-ux-mcp-server`
- `unreal-remote-control-mcp`
- `wcag-accessibility-mcp`
- `youtube-vertex-mcp`
- `claude-video`
- `taches-cc-resources`

Older AgentOS docs also reference:

- Obsidian MCP / `obsidian-vault`
- Pinecone semantic retrieval
- Codebase Memory MCP
- Playwright MCP
- Chrome/claude-in-chrome style browser tools

These are reference or archive material unless separately wired into the current FF5 runtime.

## Skills And Skill Shelves

### Curated FF5 Imported Workflow Spine

Source: `docs/SKILL_SHELF_IMPORT_AUDIT.md` and `workflow/skill-import-manifest.json`.

Imported now:

- `task-lifecycle`
- `memory-search`
- `plan`
- `plan-review`
- `execute`
- `code-review`
- `evidence-collect`
- `promote`
- `learn`
- `teach`
- `handoff`

Deferred shelves:

- `workflow/8_DEPLOY/e2e-test/SKILL.md`
- `workflow/Agents/`
- `workflow/Tools/`
- root `skills/`

### Current FF5 Workflow Skill Surface

The current workflow folder contains lifecycle and tool skills across:

- `1_ORCHESTRATE`: `auto-slice`, `context-init`, `cross-conversation-project-manager`, `product-checkpoint`, `product-owner-review`, `product-readiness`, `product-stabilization`, `task-lifecycle`, `workspace-health`
- `2_RECALL`: `memory-atlas`, `memory-search`, `vault-qa`
- `3_RESEARCH`: `deep-research`, `research`, `verify-claim`
- `4_APPROACH`: `brainstorm`, `gauntlet`, `prototype`
- `5_PLAN`: `mastermind`, `plan`, `plan-review`, `planning-ingest`, `planning-triage`, `verify-roadmap`
- `6_BUILD`: `execute`, `tdd`
- `7_REVIEW`: `code-review`, `debug-like-expert`, `diagnose`, `evidence-collect`, `bughunt-ui`, `click-path-audit`, `inspect`, plus `consider:*` lenses
- `8_DEPLOY`: `e2e-test`, `promote`
- `9_MEMORY`: `dream`, `memory`, `memory-fabric`, `memory-integration`
- `10_KNOWLEDGE`: `feature-doc`, `hindsight-local`, `kb-ingest`, `learn`, `teach`
- `11_CLOSE`: `finish-branch`, `handoff`, `mirror`, `mirror-status`
- `Tools`: skill development, security, AgentOS AI inference, backend, frontend, core, workspace organization, meta-prompts, slash commands
- `Agents`: agency-agent shelf plus `agent-audit`

### Agency Agents

Source: `workflow/Agents/agency-agents`.

Confirmed categories:

- Design
- Engineering
- Finance
- Marketing
- Paid media
- Product
- Project management
- Sales
- Security
- Spatial computing
- Specialized
- Support
- Testing

Current SOP requires assigning a lead agent before substantive work. This is the local "agency-agents" foundation for matching task type to specialist.

## Hooks And Runtime Guards

Source: `/Users/you/Claude_Fable_5/claude/.claude/hooks`.

Confirmed hook/guard surfaces:

- Context and checkpointing: `context-checkpoint-policy.sh`, `context-health-check.sh`, `transcript-size-monitor.sh`
- Coordination: `coord-session-start.sh`, `coord-session-end.sh`, `coord-pre-edit.sh`, `coord-post-edit.sh`, `coord-message-check.sh`
- Memory and handoff: `session-memory-query.sh`, `session-journal-append.sh`, `stop-write-handoff.sh`, `post-compact-resume.sh`, `pre-compact-gsd-end.sh`
- Safety and validation: `pre-tool-use-cross-repo-guard.sh`, `post-edit-typecheck.sh`, `pre-commit-browser-check.sh`, `user-prompt-route-proof.sh`, `stop-teach-enforcement.sh`
- Backup/snapshot: `session-backup-memvid.py`, `session-backup-memvid.sh`, `post-commit-vault-sync.sh`

These hooks are part of the legacy Claude Fable workspace. FF5 should either mount/import them intentionally through `agentic-os-framework` or rewrite native wrappers.

## System Prompts

Source: `/Users/you/Claude_Fable_5/claude/.claude/system_prompts`.

Confirmed prompts:

- `memory-bootstrap.md`
- `fable-5.md`
- `haiku-4.5.md`
- `opus-4.8.md`
- `sonnet-4.6.md`

Legacy backups also exist for `fable-5.md` and `opus-4.8.md`.

## Memory And Knowledge Systems

| Resource/system | Evidence anchor | Role |
|---|---|---|
| GSD | `.gsd/STATE.md`, `.gsd/plans/`, `.gsd/handoffs/`, `gsd-mcp-server` archives | Session state, plans, handoffs, runtime evidence, MCP workflow server. |
| Universal memory bootstrap | `docs/universal-agent-memory-bootstrap.md`, `CLAUDE.md` | Startup contract: hot context, state, active plan, memory digest, memory-search. |
| `memory-search.sh` | `.claude/scripts/memory-search.sh`, workflow `2_RECALL/memory-search` | Cheap grep-based warm recall over vault/memory roots. |
| `.memsearch/memory` | S56 plan and `.gsd/memory-inventory.json` | Local session-summary recall root added to warm memory search. |
| OKF | `.claude/agentic-os/okf`, S56/S57 artifacts | Long-term concept/evidence refs with validator checks. |
| Obsidian/agentos-vault | Workspace `agentos-vault`, `agentos-docs`, legacy CLAUDE docs | Long-term product knowledge, architecture, regression, phase, Docker, and session notes. |
| Pinecone | Older AgentOS CLAUDE/docs | Semantic retrieval layer for old vault system. Not confirmed as FF5 live. |
| Graphify | `docs/memory-systems-flow.md`, Workspace graphify outputs | Future/optional graph recall layer; not authoritative. |
| Codebase Memory MCP | `docs/memory-systems-flow.md` | Graph-assisted discovery layer noted as useful but not default due prior request-size/loop issues. |
| Memvid | hooks `session-backup-memvid.*` | Backup/snapshot experiments for session memory. |

## Evidence, Harness, And Guardrail Patterns

| Resource/pattern | Evidence anchor | Use |
|---|---|---|
| Golden task lanes | `harness/lanes/golden-task-lanes.json` | Repeatable model qualification across bounded real tasks. |
| Task packets | `harness/task-packet.schema.json`, `harness/task-packets/agentos/*.json` | Exact allowed/forbidden files, validation commands, required artifacts. |
| Scorecards | `harness/scorecard.schema.json` | Guardrail and qualification scoring for model runs. |
| Product-loop validator | `./ff5 validate-product-loop`, workflow scripts | Full task-packet to Teach/skill proof loop. |
| Guardrail canaries | `./ff5 guardrail-canaries` | Deterministic fail-closed tests for forbidden edits, stale replacements, forged validation, missing handoff, etc. |
| Artifact schemas | `workflow/artifact-schemas/*.schema.json` | Browser validation, warning ledger, Python/Node seam proof, gate completion, handoff resume. |
| Mini-BFCL | S29/S30 legacy plans and artifacts | Tool-use readiness testing for Fable-style routes. |
| Claude Code vs OpenCode parity | S47/S29 legacy plans | Runtime parity question for alternative coding runner. |

## Archived Product/Domain Tool Influences

These are not AgenticOS core, but they shaped the conditional tool shelves and product-class gates:

- RunPod deployment and runtime ops
- RunPodctl
- ComfyUI workflow imports and ComfyUI port discipline
- Fal / fal.ai workflow notes and MCPs
- FFmpeg MCP
- Figma MCP
- Unreal Remote Control MCP
- WCAG accessibility MCP
- YouTube Vertex MCP
- AgentOS GPU handlers
- Browser/Playwright proof
- Security scan and threat-model gates
- UI/UX and frontend design skill shelves
- Backend controller/Zod/Prisma skill shelves

## Not Found Or Ambiguous

| Resource | Result |
|---|---|
| DietrichGebert/ponytail repo | No local clone, URL, or explicit source-review file found in the scanned paths. The minimality ladder exists as a user-provided concept and partially overlaps local YAGNI/minimum-change docs. |
| SakanaAI/fugu as actual runtime | Explicitly not the current runtime. FF5 route config says `not_sakana_fugu_runtime: true`; S27 made Fugu a proposal/consumer layer. |
| GStack installed runtime | GStack appears in legacy `CLAUDE.md` as a copied command section. I did not find proof that GStack is installed or currently wired into FF5 runtime. |
| Graphify as authoritative memory | Present as future/optional graph layer and old outputs, not a required live FF5 memory source. |
| Pinecone as current FF5 memory backend | Present in older AgentOS/Obsidian docs; not confirmed as current FF5 dependency. |

## Practical Takeaway

The current FF5 AgenticOS is not one borrowed framework. It is a curated runtime built from:

1. A pinned `agentic-os-framework` kernel.
2. Claude Code/OpenCode/LiteLLM/RunPod route experiments from `Claude_Fable_5/claude`.
3. A Fugu-inspired but fail-closed route proposal model.
4. Co-Scientist/Superpowers-style planning and gauntlet workflows.
5. Agency-agent specialist assignment.
6. OKF/GSD/Obsidian/memory-search durable memory.
7. Karpathy/autoresearch-style experiment discipline.
8. Ponytail/YAGNI-style minimality rules, currently needing a canonical checked-in source note.
9. Schema-backed harness proof: task packets, scorecards, browser proof, warning ledgers, seam proof, handoff proof, and Teach artifacts.
