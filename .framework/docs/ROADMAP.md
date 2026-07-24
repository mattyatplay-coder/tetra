# AgentOS Framework — Production Roadmap

Status: framework foundation complete and hardening in progress (S01-S32).
This doc maps what's done,
what's needed for production, and what's optional polish. Lives alongside:

- **`STATE.md`** — slice-by-slice history (append-only).
- **`FRAMEWORK_OVERVIEW.md`** — how things work today.
- **`ROADMAP.md`** (this file) — what's next.

Refresh whenever a tier item ships or a new requirement surfaces.

---

## ✅ DONE (S01-S32)

### Governance + identity (Pillar 1, 3)
- **S01** SessionStart repo-identity hook + PreToolUse cross-repo write guard.
- **S03** Reality-Checker `reality-check.sh` + GitHub Actions workflow.
- **S04** `handoff.sh` writes durable session artifacts.
- **S09** SessionStart STATE.md digest hook + Stop hook captures session-end state.
- **S17** `install.sh` handles existing real dirs (empty → symlink; non-empty → graft).

### Workspace + migration (Pillar 9)
- **S02** Per-repo CLAUDE.md templates + `install.sh` end-to-end install.
- **S06** `AgentOS-development` migration from Workspace (8.96 GB, 28,546 files).
- **S07** `AgentOS-production` migration (5.1 GB, 4,414 files).

### Knowledge (Pillar 7)
- **S05** `kb-ingest.sh` — lossless vault ingest with mandatory `Source:` line.

### Agent triad (Pillar 5)
- **S10** `plan-reviewer` + `evidence-collector` agents → working.
- **S11** `/promote` skill recipe → end-to-end loop closed.
- **S16** `ui-bughunt` agent → working (Playwright MCP integration).

### Security (entirely on the deepsec-found findings)
- **S11** catalogRoutes: 10 findings closed (1 CRITICAL + 3 HIGH + 4 MEDIUM + 2 BUG).
- **S13** 4-route broaden scan, 8 new CRITICALs closed (audio/export/gpu/stagecraft).
- **S14** Final 2 CRITICALs (audio mass-IDOR + stagecraft scene scoping).
- **S15** 3 residual HIGHs (export clip SSRF/LFI + DELETE ownership).

### Tooling
- **S12** Playwright MCP installed at user scope; deepsec scaffolded in both repos; free baseline scans done.
- **S18** `/inspect` skill — user-driven in-browser annotation via claude-in-chrome MCP. Live-verified, two real bugs surfaced + fixed during the same session (closure-state click handler, app-keyboard-shortcut interference).
- **S19-S20** Framework build and mirror alignment.
- **S21** `/memory-atlas` — compiled recall bundles, retrieval contracts, freshness markers, and source-linked atlas.
- **S22** `/agent-audit` — role scorecards and quality telemetry.
- **S23** `/workspace-health` — workspace drift radar.
- **S24** `/planning-ingest` — non-destructive import/index of planning Markdown.
- **S25** `/planning-triage` — duplicate and preferred-source lookup guide.
- **S26** `/product-readiness` — product-entry go/no-go scan.
- **S27** `/product-stabilization` — product edit safety gate.
- **S28** `/product-checkpoint` — non-destructive checkpoint of dirty product worktrees.
- **S29** `/product-owner-review` — lane-based owner review for checkpointed product WIP.
- **S30** `/task-lifecycle` — per-task evidence binder and readiness checker for user review.
- **S31** `/auto-slice` lifecycle bridge — orchestrator stage state now writes to the evidence binder.
- **S32** lifecycle promotion gate — Reality-Checker now blocks missing or incomplete lifecycle evidence.

### Session totals so far
- Subscription quota burn: **$11.83** (5 deepsec process runs).
- Commits shipped: **10** across the two product repos (4 prod / 4 dev for security + 1 prod / 1 dev each for S14 + S15).
- Files added to framework: **40+** (agents, skills, scripts, docs, templates).

---

## 🚧 NEEDS DOING — production readiness

Tiered by criticality. Estimates are honest; small changes have small estimates.

### P0 — launch blockers (must close before any external traffic)

| Item | Why it blocks launch | Effort | Notes |
|---|---|---|---|
| **Secret rotation** | `.mcp.json` with local connector/secrets exists in product repos. Rotate/confirm before launch or remote sharing. | ~30 min | Deferred until AgentOS launch readiness. |
| **Pre-launch hardening sprint** | Deepsec and product scans still show non-critical launch risks. | 1-2 days | Re-scan when product surface stabilizes. |
| **Running services from new locations** | Product work should run from `/AgentOS/...`, not old Workspace paths, before launch validation. | ~10 min | Restart services from canonical repos when product work resumes. |
| **Lifecycle CI/PR reporting** | Reality-Checker blocks missing lifecycle evidence locally; GitHub Actions should surface the lifecycle report cleanly in PR comments. | ~45 min | Next framework slice candidate. |

### P1 — quality-of-life (ship this quarter)

| Item | Value | Effort | Notes |
|---|---|---|---|
| **`/auto-slice` executes stage agents directly** | The bridge records state; a later executable runner could dispatch researcher/plan-reviewer/code-reviewer automatically. | ~1-2 hrs | Optional. Current bridge is enough to prevent lifecycle drift. |
| **`/research-and-plan` skill** | Chains research (web search, vault query) + slice-plan template + auto-fill the obvious fields. | ~30 min | S19 companion. |
| **Multimodal `/ingest-media` skill** (Path A: ffmpeg + whisper.cpp local) | Lets agent "see" video / "hear" audio via local preprocessing → keyframes + transcript → vault. Zero API cost. | ~60 min | Path B (Gemini native) is later; Path A covers ~80% of use. |
| **`stop-write-handoff` hook auto-fires `handoff.sh`** | Stop hook is currently a stub. Wire it so every session-end writes a handoff automatically (with synthetic summary if not supplied). | ~15 min | Cleanup item — handoff.sh exists, just unwire the stub. |
| **Pinecone sync wiring** | The vault has 52 records in Pinecone but no auto-sync. New vault notes don't make it to the semantic index until manually run. | ~30 min | Find existing `npm run mem:vendor:ingest` script + wire to a Stop hook OR `/kb-ingest` post-step. |
| **`install.sh` `--update` flag** | Currently install.sh is install-only. Add `--update` that retargets stale symlinks + adds new framework entries to existing repos without clobbering anything else. | ~20 min | Matters when adding skills/agents to existing installed repos. |
| **MasterExportService execFile refactor** | S13 closed the RCE via `exportName` allowlist (input validation). Deeper fix is to replace `execAsync('ffmpeg ... "${path}"')` with `execFile(['ffmpeg', ...args])` so paths never reach the shell. | ~30 min | Defense in depth on RCE. Apply before launch. |
| **Per-resource scoping in stagecraft `deleteImportedScene` + `updateImportedScene`** | S14 only fixed `activateScene`. Same `where: { id: sceneId }` pattern in delete/update is exploitable. | ~20 min | Mirror the activateScene fix. |
| **Code-review agent runs in CI on every PR** | Pair with the existing reality-check workflow. Block merges on critical findings. | ~30 min | Needs S19 code-reviewer landed first. |

### P2 — nice to have (post-launch)

| Item | Value | Effort | Notes |
|---|---|---|---|
| **Voice annotations in `/inspect`** | MediaRecorder → whisper.cpp local → transcript inline with annotation. Replaces typing for cases where you want to ramble. | ~45 min | S18 deferred this. |
| **App-rendered annotation overlay** (Alternative #2 from S18 plan-review) | Move the `/inspect` overlay into the React tree (gated by `?inspect=1`). Eliminates all "interferes with the host page" risks. Lives in the codebase, themable, persistent. | ~2 hrs | Promote from injected-IIFE MVP to first-class after dogfood validates the pattern. |
| **`/bughunt-ui` CI integration** | Run `ui-bughunt` against deployed PR previews. Comment findings on the PR. | ~1 hr | Needs deployment previews wired (Vercel preview URLs). |
| **GPUWorkerClient `resolveParamUrls` deeper fix** | S13 closed the boundary; the client-side localhost-substring + relative-path-to-loopback rewriting is still there. | ~30 min | Defense in depth on SSRF. |
| **Per-export ownership chain (real Prisma Export model)** | S15 derives projectId from filesystem walk. A proper `Export(id, projectId, userId, type, createdAt)` table would enable real auditing. | ~2 hrs (schema + migration + controller refactor) | DB migration scope, plan-review before. |
| **MEDIUM#2 full Zod schemas across 14+ catalog routes** | Project convention is Zod. Catalog has zero validation. Audio/export/gpu/stagecraft also gap-ridden. | 1 day | Big batch — plan as its own slice with `.strict()` policy + per-route schema design. |
| **Codex parity (Pillar 10)** | Test the agent specs + skill recipes against Codex CLI. Currently designed compatible but never run. | ~2 hrs | Low priority unless Codex becomes a primary tool. |
| **`worktree-setup.sh` becomes a hook** | Currently manual-invoke after `git worktree add`. If git ever exposes a CC-hookable event, wire it. | ~15 min | Blocked on Claude Code feature; track upstream. |
| **Per-IP rate limiting on `/scene/*` paid endpoints** | S14 added quota gates. Per-IP throttle would prevent quota-burn distributed attacks. | ~30 min | Pre-launch if any abuse pattern emerges. |
| **Live console-error monitoring during `/inspect`** | Stream console errors to the agent in real-time during annotation sessions. Catches "I clicked X and the page broke." | ~30 min | Nice-to-have on top of `/inspect`. |

---

## 🧭 Definition of done — what "production-ready" means

The framework is production-ready when:

1. ✅ All P0 items closed.
2. ✅ A full task lifecycle dogfood reaches `ready_for_user_review: true` with durable evidence.
3. ✅ The framework GitHub repo exists with clean history and pushed framework commits.
4. ✅ Both product repos are up-to-date with the framework migration; the running localhost servers serve from the new location with security fixes loaded.
5. ✅ Secret rotation complete; Workspace originals archived or deleted.
6. ✅ Pre-launch hardening sprint conducted on the final product surface (not the current stale findings list).

P1 items are not blockers; ship without them, evolve in production.

---

## 🚪 Open decisions

These need a CEO call before they can move forward:

1. **Should `/auto-slice` become executable around `/task-lifecycle` next?** Strong recommend yes.
2. **Multimodal path A / B / C?** Recommend A (local ffmpeg + whisper.cpp) first; layer B (Gemini API) only when needed.
3. **When does the pre-launch hardening sprint happen?** Recommend: after audio-page rebuild + 153-A LoRA work lands, just before public launch.
4. **What's the canonical workflow for non-trivial slices?** P0 #1 (code-reviewer agent) closes this, but also need to decide: do we want `/plan-review` to be mandatory or opt-in? CLAUDE.md says mandatory for new features, exempt for bug fixes <20 lines + behavior-preserving refactors. Confirm this hasn't drifted.
5. **Approve the `AgentOS-framework` repo name?** Or prefer something else (`agentic-os-framework`, `AgentOS-os`, etc.).

---

## 📋 External adoption (the 7 GitHub repos referenced earlier)

| Repo | Current use | Recommended action |
|---|---|---|
| obra/superpowers | Plugin enabled, `superpowers:code-reviewer` accessible | Use for P0 code-reviewer wrapper |
| msitarzewski/agency-agents | Cited as pattern in our `evidence-collector` | Cherry-pick more agent personas as needed |
| mattpocock/skills | Not in use | Pull TypeScript-specific recipes for backend work |
| karpathy/autoresearch | Not in use | Study patterns for `/auto-slice` orchestrator (S20) |
| going-doer/Paper2Code | Not in use | Only relevant to ML research pipeline |
| filiksyos/gitreverse | Not in use | One-off audit tool, not framework-critical |
| glittercowboy/taches-cc-resources | Not in use | Browse opportunistically for skill candidates |

---

## 🧮 Effort summary

| Tier | Items | Total effort (optimistic) | Total effort (realistic) |
|---|---|---|---|
| P0 | 6 | ~3 hrs (excl. hardening sprint) | ~1.5 days |
| P1 | 9 | ~6 hrs | ~2 days |
| P2 | 10 | ~7 hrs | ~3 days |
| **Total to ship** | **P0 + critical P1** | **~9 hrs** | **~3.5 days** |

**Realistic shortest path to production**: 3-4 focused days, assuming no surprises from the pre-launch hardening pass.

---

## Update policy

- Mark items DONE by moving them to a `## ✅ DONE` block at the top (with slice ID).
- Add new items as they're identified — don't let scope creep happen silently.
- Re-tier when product reality shifts (a P2 becoming a P0 should be obvious in retrospect).
- Refresh the "effort summary" table whenever a tier moves.

Last refresh: 2026-05-13 by Claude end of session, after S18.
