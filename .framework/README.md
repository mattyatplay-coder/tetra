# agentic-os-framework

Slice-driven coding workflow framework for Claude Code + Codex CLI. Built
around four principles:

1. **Fresh context per slice** — every unit of work is small enough to fit
   one clean context window.
2. **The plan IS the contract** — no code without a plan file. Enforced by
   PreToolUse hook.
3. **CONTEXT.md as lingua franca** — one file per repo. Every agent reads
   it before touching code.
4. **Three-layer memory** — Hot (always loaded), Warm (on-demand via grep),
   Cold (content-addressed via sha256).

## What's inside

```
.
├── agents/         8 specialist personas (researcher, plan-reviewer,
│                   implementer-via-skills, code-reviewer, ui-bughunter,
│                   evidence-collector, reality-checker; orchestrator skill)
├── skills/         20+ user-callable verbs (/research, /plan, /code-review,
│                   /promote, /mirror, /triage-parent, /memory-search, ...)
├── hooks/          PreToolUse cross-repo guard + plan-required enforcer +
│                   PostToolUse transcript-size monitor + SessionStart
│                   identity card
├── scripts/        Backing scripts (kb-ingest, mirror, mirror-status,
│                   memory-search, triage-parent, audit-skill, context-init,
│                   promote, reality-check)
├── templates/      slice-plan.md, CLAUDE.* templates, handoff template
├── rules/          Per-area rules (frontend, backend, gpu-worker, docs)
└── docs/           ROADMAP.md, FRAMEWORK_OVERVIEW.md
```

## The slice loop

```
/research → /brainstorm → /plan → /plan-review → /execute →
/code-review → /bughunt-ui → /promote → /handoff
```

Each step is a gate. Each gate has a structured output contract. The
`/auto-slice` orchestrator chains them with user-confirmation between
stages.

## Installation

```bash
# In a target repo:
bash /path/to/.framework/scripts/install.sh
```

The installer:
- Symlinks `.claude/{agents,skills,commands,hooks,rules}` into `.framework/`
- Drops a per-role `CLAUDE.md` at the repo root
- Wires `.claude/settings.json` with framework hooks
- Skips clobbering anything that already exists; converts empty real-dirs
  to symlinks; grafts per-entry symlinks into non-empty real-dirs

## Key design sources

The framework cherry-picks from:
- **gsd-2** — fresh-context-per-task, slice-as-contract pattern
- **karpathy/autoresearch** — single-file-edit reviewable iteration
- **agency-agents** — personality-driven specialist personas
- **TÂCHES `/consider:*`** — explicit thinking modes
- **obra/superpowers** — brainstorming, writing-plans, writing-skills
  meta-trio
- **mattpocock/skills** — CONTEXT.md as shared language, caveman
  token-economy, skill auditor pattern

## License

Private framework for the AgentOS project. Open-sourcing tracked in
`docs/ROADMAP.md`.
