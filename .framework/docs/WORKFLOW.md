# AgentOS Workflow — Research → Ship, End to End

Living document. Last refreshed: 2026-05-31.

How to take a new feature from "idea" to "shipped + documented" using the
framework. Canonical home: `.framework/docs/` (flows to every repo via the
`.framework` submodule). Read it from `AgentOS-development/.framework/docs/WORKFLOW.md`.

---

## TL;DR

The unit of work is a **slice** (one vertical feature, not a 5-line fix).
`/auto-slice "<topic>"` drives the whole loop and stops to ask you **only when
it matters** (clean verdicts auto-advance; messy verdicts or
destructive/outward-facing actions gate). You confirm results; the framework
drives the next call.

```
/auto-slice "<topic>"
 Stage 0  name the slice + one-sentence goal     ← this IS your "goal" (no /goal command)
 Stage 1  /research      survey repo + vault + (sparingly) web
 Stage 2  /brainstorm    3 approaches, kill 2     — OR /gauntlet for hard/high-stakes
 Stage 3  /plan          → .gsd/plans/<slice-id>.md
 Stage 4  /plan-review   verdict: PROCEED / PROCEED_MODIFIED / DO_NOT_PROCEED
 ───────── ▲ READY FOR IMPLEMENTATION = PROCEED here ─────────
 Stage 5  /execute       implements, commits per task
 Stage 6  /code-review   APPROVE / REQUEST_CHANGES / BLOCK
 Stage 7  /bughunt-ui    (skip for backend / no-UI slices)
 Stage 8  /promote       Reality-Checker gate: PASS / NEEDS_INFO / BLOCK
 Stage 8.5 /feature-doc  durable manual → docs/features/<slug>.md + vault   (non-trivial slices)
 Stage 9  deploy + /handoff
```

You can run any stage by hand; `/auto-slice` just removes the "which command
next?" overhead and **persists across sessions** in
`.gsd/tasks/<slice-id>/lifecycle.json`.

---

## Starting a session

1. Open Claude Code in the repo. The SessionStart hook prints the **identity
   card** + the **Session Anchor** (your immutable goal).
2. Then:
   - **New feature** → `/auto-slice "the feature"` (it asks for a slice-id +
     one-sentence goal at Stage 0).
   - **Unsure what's next** → `/memory-search <topic>`, skim `.gsd/STATE.md`,
     then `/auto-slice`.
   - **Resuming a slice** → `bash .framework/scripts/auto-slice.sh --slice-id <id> --next`.

---

## When is it "ready for implementation"?

Two gates, in order:

1. If you ran **`/gauntlet`**: it tournaments approaches until they converge,
   then runs the winner through a **verification pass** that emits a `ready:
   true/false` boolean + per-step ledger (`.gsd/plans/<slice-id>-gauntlet.md`).
   A `ready:false` step is a blocker to fix *before* planning.
2. **`/plan-review` returns PROCEED.** That is the green light to `/execute`.
   Do not start coding before PROCEED.

`/brainstorm` is the light version (3 approaches, kill 2). Use `/gauntlet` only
when the approach is wide-open and high-stakes.

---

## The "goal" — two layers, no `/goal` command

There is **no `/goal` slash command**. The goal lives in two places:

- **Per-slice goal** — the one sentence you give `/auto-slice` at Stage 0.
  Create it when you start the slice. Stored in the lifecycle binder.
- **Session north-star** — the **Session Anchor**
  (`.gsd/runtime/session-anchor.md`), printed at every session start. It holds
  the immutable goal + current path. Hand-curated; update it at phase
  transitions, not per task.

---

## Context pressure

The `transcript-size-monitor` hook watches transcript size and **nudges —
advisory, never a loop, never blocking**:

| Size | Nudge |
|---|---|
| < 5 MB | silent |
| ~5 MB | commit + update STATE |
| ~8 MB | commit + `/handoff` + start a fresh session |
| ~15 MB | loud warning |

Using a goal does **not** auto-start a loop. (`/loop` is a separate, manual
tool for recurring tasks.) When you hit ~8 MB, take the handoff and start clean.

---

## New session: compact or clear?

**Run `/handoff` first.** It writes two files:
- `.framework/SESSION.md` — current-state cursor (overwritten each call); a
  fresh session reads this first.
- `.gsd/handoffs/<session-id>.md` — durable record (one per session, never modified).

Then:
- **`/compact`** — keep going in the *same* thread (summarizes, lossy). Handoff
  first so the precise diff survives compaction.
- **`/clear`** — fresh session. **Recommended for a real break** (e.g., after
  the 8 MB nudge).

**Restart from where you left off:** the new session prints the anchor → read
`.framework/SESSION.md` for the cursor → if mid-slice, `auto-slice.sh --next`
resumes at the first incomplete stage.

---

## Filing into the karpathy Obsidian wiki

Two entry points, both write to the vault's immutable `raw/`:

- **`/kb-ingest <file>`** — ingest a research doc (copies to `raw/`, makes a
  summary + index entry; never deletes the original).
- **`/handoff` step 5 / `/feature-doc` step 6** (`session-fileback.sh`) — file
  a session's *findings* or a feature manual into `raw/` with a `sources:` array.

The **`raw/ → wiki/` compile is deferred to Obsidian's karpathywiki plugin
watcher** — a hook can't trigger it, so the wiki page appears once Obsidian
processes `raw/`. Recall later with **`/vault-qa <question>`** (reads
`wiki/` + `raw/` as plain files, cites the source, files findings back).

---

## Completing a session

1. `/promote` → **PASS**.
2. (non-trivial) `/feature-doc <slice-id>` → manual at `docs/features/<slug>.md`
   + filed to vault.
3. Execute the slice's `deploy_plan` (commit / push / PR).
4. `/handoff` — rotates `active_slice` to the next queued slice, writes the
   durable record, files findings.
5. `/clear`.

---

## Roadmap with phases

Yes. The framework roadmap lives in **`.gsd/STATE.md`**: a **milestone
registry** + the **active_slice** + a queue of upcoming slices, with one
`.gsd/plans/<slice>.md` per slice. Milestones are the "phases"; slices are the
work items inside them.

---

## Dev-repo reality (read this if you're working in `AgentOS-development`)

The dev repo currently runs an **older GSD format + its own `.AgentOS/`
handoff system** alongside the framework. To avoid noise/duplication, only the
**4 protection hooks** are wired there. So today, in dev:

- ✅ identity card + anchor print on startup; ✅ context-size nudges fire;
  ✅ all 32 framework skills work when invoked; ✅ cross-repo guard +
  prod-endpoint bash-guard active.
- ❌ no GSD state digest on startup (`session-start-print-state` dormant)
- ❌ no auto-handoff on session stop (`stop-write-handoff` dormant) — **run
  `/handoff` manually**
- ❌ no `plan-required` gate (it can't parse the old `.gsd/STATE.md` format)
- ⚠️ the dev `CLAUDE.md` still points at the *old* vault
  (`~/Workspace/AgentOS-vault/` + Pinecone); the framework points at
  `AgentOS-vault/`. Reconcile before relying on wiki recall in dev.

**Migrating dev's `.gsd/STATE.md` to the framework slice format** (and
consolidating the two vault paths) is the one contained slice that turns the
dormant hooks on and makes the loop fully self-driving.

---

## Quick skill reference

| Phase | Skill | What it does |
|---|---|---|
| Recall | `/memory-search`, `/vault-qa`, `/research` | find prior art before rereading |
| Approach | `/brainstorm`, `/gauntlet` | choose the approach (kill the rest) |
| Plan | `/plan`, `/plan-review` | write + adversarially review the plan |
| Build | `/execute`, `/tdd`, `/diagnose` | implement; test-first; fix bugs |
| Review | `/code-review`, `/bughunt-ui`, `/click-path-audit`, `/evidence-collect` | catch defects |
| Ship | `/promote`, `/feature-doc`, `/handoff` | gate → document → record |
| Knowledge | `/kb-ingest`, `/vault-qa` | feed + query the wiki |
| Orchestrate | `/auto-slice` | drive all of the above with gates |
