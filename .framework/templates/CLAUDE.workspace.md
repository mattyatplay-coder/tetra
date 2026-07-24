# CLAUDE.md — AgentOS workspace (TEMPLATE)

Reference copy of the live `/AgentOS/CLAUDE.md`, synced into the framework so a
fresh clone carries the current workspace rules. **The live file is authoritative** —
edit `/AgentOS/CLAUDE.md`, then re-sync this copy. Framework-general rules are
promoted into `.framework/rules/` (e.g. memory verify-on-read now lives in
`.framework/rules/memory-verification.md` and auto-loads every session).

---


Workspace at `/Users/you/AgentOS/`. Governs framework + product repos.

The framework at `.framework/` is the source. The workspace `.claude/` symlinks into it.
Each product repo will get the same treatment after migration.

## Structure

| Path | Purpose |
|---|---|
| `ETHOS.md` | The "why": decision priority + the 10 Pillars (single source). |
| `DESIGN.md` | Visual system: real UI tokens, fonts, WARM SAGE palette. |
| `AGENTS.md` | Codex-facing mirror of this file, organized by workflow phase. |
| `.framework/` | Source: agents, skills, hooks, rules, templates, scripts |
| `.claude/` | Workspace Claude Code config (symlinks to `.framework/` subdirs) |
| `.gsd/` | Workspace GSD state (STATE.md, milestones/) |
| `AgentOS-development/` | Dev repo target. Not yet migrated from `Workspace/AgentOS/`. |
| `AgentOS-production/` | Prod repo target. Not yet migrated from `Workspace/AgentOS-production/`. |
| `AgentOS-vault/` | Lossless knowledge vault: `raw/` + `index/` + `summaries/` + `atlas/`. |

> Governance docs: [`ETHOS.md`](ETHOS.md) (priority + Pillars) and
> [`DESIGN.md`](DESIGN.md) (UI tokens) are the canonical homes for those topics —
> link to them rather than restating.

## Status

SKELETON. All `.framework/` entities are stubs. No working hook logic. No CI workflow. No migration yet.

## Decision priority

1. Correctness  2. Reproducibility  3. User control  4. Speed  5. Cost  6. Maintainability  7. Simplicity  8. Vendor independence

## Hard rules

- Repo identity is verified by the SessionStart hook before any edit (Pillar 1).
- No information lives only in chat. If it matters, a hook wrote it to a file.
- Dev → prod promotion only via `/promote` + Reality-Checker CI gate (Pillar 8).
- Knowledge vault: never delete `AgentOS-vault/raw/` originals (Pillar 7).
- The framework supports Claude Code AND Codex. Durable state is plain markdown (Pillar 10).
- ComfyUI workflow ports must use `/comfy-port` before implementation: first map the conditioning contract (inputs, model entry point, timing/frame range, AgentOS worker seam, proof metadata, obvious fixture). A workflow is not considered ported just because AgentOS transports the same fields; metadata must prove each meaningful input reaches the same conditioning role.

## Communication rules (CEO-facing)

The user is the CEO. The agent is the interpreter/guide and has done the majority of project research. Communicate accordingly:

- **Plain speak / ELI5.** No jargon unless asked. Few tokens. To the point.
- **Give recommendations, not choices.** State the one thing to do and why. If the CEO wants alternatives, they'll ask.
- **Questions must include a concrete example.** "Should we use X?" is bad. "Should we use X (e.g. `flock` on a single JSON file) instead of Y (4 separate file writes)?" is good.
- **Be polite. Explain the exact reason.** "We need to do it this way because [specific failure mode]" — not "best practice says so."
- **Never recommend anything without ≥2 reputable agreeing sources.** No exceptions. If you can't cite two, mark it as opinion.
- **Treat vault/atlas/memory as hearsay until sourced.** Internal notes are not facts. Verify against current code or external sources before stating as truth.
- **Never state something as fact without backing.** If unsure, say so.

## Updating the framework pin

`.framework/` is a git submodule pinned to a specific commit of `mattyatplay-coder/agentic-os-framework`. To advance the pin:

```
cd .framework && git pull origin main && cd ..
git add .framework
git commit -m "chore(workspace): bump .framework submodule pin"
```

Fresh clones must run `git submodule update --init --recursive` before the workspace is usable (otherwise `.framework/` is empty and the `.claude/` symlinks dangle).

## Memory verification (verify-on-read)

The full protocol — verify-on-read (`verify_hint` → pass/stale/skip/error), hint authoring
(the 4 allowed commands), confidence/decay recall weighting, and rollback — lives in
[`.framework/rules/memory-verification.md`](.framework/rules/memory-verification.md), which
auto-loads from `.claude/rules/` every session. Treat vault/atlas/memory as **hearsay until a
memory's `verify_hint` passes**; verify against current source before asserting.

## Open work

See `.gsd/STATE.md` for active slices.
