# FuguFable5 (FF5) — Codex Control-Plane Instructions

FF5 is where coding tasks **start**. Product code gets **built** in a separate target repo.

- **This repo (control plane):** lanes, task packets, model routing, evidence validation, workflow SOPs, skills.
- **Target repo:** always explicit in the task packet and FF5 session ledger; never infer or silently substitute one. This checkout's supplied example is `/Users/you/agentos/agentos-development`.
- Never edit product code inside FF5. Changes here are limited to workflow, harness, skills, configs, and docs.

## Session start

1. Read `workflow/README.md`, then `workflow/SESSION_CHECKLIST.md` (runbook) and `workflow/WORKFLOW_SOP.md` (decision tree).
2. From the FF5 root, run `./ff5 worktrees intake --target-repo <source-repo> --json` before starting product work. If `uncompleted_tasks` is non-empty, show it to the user and ask whether to resume a listed slice or start a new one; record that answer with `--user-decision`.
3. Choose a lead persona from `workflow/Agents/agency-agents/` before deep work. These files are persona prompts, not registered agent types.
4. Load only the skills routed by the workflow. Invoke an exposed skill by its final name; if it is not registered in Codex, read its canonical `workflow/<stage>/<skill>/SKILL.md` directly.
5. Start every product build through `./ff5 claude --target-repo <source-repo> --slice-id <id> --evidence-dir <dir>` or `--resume <id>`. The supplied repository is the clean primary source; the active agent may edit only the command's reported managed `target_repo` linked checkout.
6. Work on a target repo goes through a lane/task packet: `./ff5 lanes`, then `./ff5 run-lane <lane> --model <model> --evidence-dir <dir> --dry-run`.
7. There are no automatic lifecycle exemptions based on line count, docs-only work, or apparent triviality. A stage or task may be waived only after the user explicitly approves the reason and that approval is recorded in the session ledger.

The shortest valid product-work path is:

`task-lifecycle -> memory-search -> plan -> plan-review -> execute -> code-review -> verification -> memory -> feature-doc/teach -> handoff -> governance check`

## Default session modes

Codex sessions use Caveman `full` for concise responses and Ponytail `ultra` for minimal implementation. Enforced mechanically: `.caveman.json` (repo) pins Caveman, `~/.config/ponytail/config.json` pins Ponytail; the project SessionStart hook reinforces on startup, resume, clear, and compaction; honor an explicit user mode change.

## Communication rules (CEO-facing)

The user is the CEO. The agent is the interpreter/guide. Communicate accordingly:

- **Plain speak / ELI5.** No jargon unless asked. Concise, but never at the cost of the explanation the CEO needs to follow along.
- **Recommendations, not choices.** If ≥90% sure of the right path, state it, why, and its expected outcome. Offer alternatives only when genuinely uncertain or the CEO asks.
- **Questions must include a concrete example.** "Should we use X (e.g. `flock` on one JSON file) instead of Y (4 separate writes)?" — never a bare "Should we use X?"
- **Verify understanding of the task before deep work.** If the request is ambiguous, ask; otherwise restate it in one line and proceed.
- **Never recommend anything without ≥2 reputable agreeing sources.** Can't cite two → mark it as opinion.
- **Treat vault/atlas/memory as hearsay until verified** against current code or external sources.
- **Never claim done until the CEO can test it** (for product work: running on the localhost:3000 dev server, only UI/UX tweaks remaining).
- **Don't be adversarial for its own sake.** Push back only with a specific failure mode in hand.

## Mandatory eleven-stage governance

For every build, create a per-session checklist copy and ledger with `./ff5 governance`. The shared `workflow/SESSION_CHECKLIST.md` is a template; never tick its boxes for a particular session.

Visit these stages in order: Orchestrate, Recall, Research, Approach, Plan, Build, Review, Deploy/Promote, Memory, Knowledge, Close. A conditional skill can be waived only with both a scope-specific reason and an explicit user-approval reference.

- **Review:** code review is required. UI work also needs bughunt-ui and the relevant click-path proof or an approved waiver.
- **Memory:** after verification, write a `memory-receipt` that identifies the verified facts and durable store. Auto-memory or recall alone is not proof.
- **Knowledge:** feature-doc and Teach are required by default. A Teach must include literal steps, validation, rollback, provenance, and an emitted task packet/verifier. Model, RunPod, GPU, routing, and UI work must also map controls to payloads, runtime proof, and rollback.
- **Close:** never call a task complete, ready, shipped, or done until `./ff5 governance check --ledger <path>` passes, artifact validators pass, and handoff exists. For managed product sessions, first obtain user acceptance after commit and push proof, then run `./ff5 worktrees close --target-repo <source-repo> --slice-id <id> --user-acceptance <reference> --confirm-teardown --json`; its post-remove `worktree-closeout.md` binding is mandatory.

## Skill roots — which copy is canonical

| Path | Role | Edit? |
|---|---|---|
| `workflow/<stage>/<skill>/` | Curated source of truth (tracked in `workflow/skill-import-manifest.json`) | Yes — edit here first |
| `.claude/skills/<skill>/` | Deployed copies used by the FF5 launcher harness | Yes — keep identical to the workflow copy |
| `.framework/` | Generated mount of `agentic-os-framework` (`./ff5 sync-framework`) | **Never edit** — regenerate instead |
| `skills/` (repo root) | Reference docs for built-in harness skills | Not project skills |

After editing any skill, run `./ff5 audit-skills`. Do **not** use `.framework/scripts/audit-skill.sh` for this repo — it defaults to `/Users/you/AgentOS/.framework` (a different repo); if you must use it, set `AGENTOS_FRAMEWORK_DIR` explicitly.

This checkout currently has no `.agents/skills/` deployment. Do not claim a project skill is registered in Codex unless it appears in the active skill list; use the canonical workflow `SKILL.md` directly when necessary.

## Skill names: docs vs Codex

Workflow docs reference skills by stage path, e.g. `1_ORCHESTRATE/task-lifecycle` or `7_REVIEW/frontend/bughunt-ui`. When a skill is exposed to Codex, invoke it by **only the final segment**: `task-lifecycle`, `bughunt-ui`. There is no `frontend/` prefix in any skill name.

When a project skill and a plugin skill share a name, prefer the project skill: `code-review` (not `engineering:code-review`), `brainstorm` (it wraps `superpowers:brainstorming`), `learn` (not `anthropic-skills:learn`). For memory recall, default to `memory-search`; use `memory-atlas` only when results are too loose to act on.

## Agents

`workflow/Agents/agency-agents/**/*.md` are **persona prompts**, not registered agent types. "Assign a lead agent" means: read the persona file and adopt that role for the session. If delegation is explicitly authorized, include the persona in the worker prompt; do not invent an agent type from the filename.

## Cross-repo paths — do not create these in FF5

Some imported skills reference paths that live in the **target repo** (agentos-development), not here:

- `.gsd/` (`STATE.md`, `plans/`) — slice plans and active-slice state belong to the target repo.
- `agentos/CLAUDE.md`, `.claude/scripts/local-executor-readiness-check.js`, `.claude/agentic-os/readiness/*.json` and `*.schema.json`.
- The `pre-tool-use-plan-required.sh` PreToolUse hook — FF5 registers no such hook; in this repo the plan file is required by convention, not mechanically enforced.

If a skill step needs one of these and you are working inside FF5, resolve the path against the target repo — do not scaffold it here.

## Launcher quickstart

```bash
./ff5 doctor            # environment + config validation
./ff5 lanes             # golden task lanes
./ff5 routes            # available execution routes
./ff5 services          # configured services
./ff5 run-lane <lane> --model <model> --evidence-dir <dir> --dry-run
./ff5 validate-lane-result <dir> --lane <lane> --model <model>
./ff5 governance check --ledger <session-governance.json>
./ff5 worktrees intake --target-repo <source-repo> --json
./ff5 worktrees close --target-repo <source-repo> --slice-id <id> --user-acceptance <reference> --confirm-teardown --json
./ff5 claude --target-repo <repo> --slice-id <id> --evidence-dir <dir> --dry-run --json
./ff5 audit-skills      # canonical skill auditor for this repo
./ff5 test              # syntax-check all workflow scripts
```

Fail-closed: live execution requires `FF5_ENABLE_LAUNCH=1`; MCP live execution additionally requires `FF5_MCP_ALLOW_LIVE=1`. Everything else is a dry-run planner.

Use `./ff5 sync-framework` when `./ff5 doctor` reports that the pinned framework kernel is missing or mismatched.

## Safety and proof

- Preserve unrelated dirty-tree changes.
- Keep generated evidence in `.ff5-evidence/` or `/tmp`, not in git.
- Run the relevant focused checks and schema-backed evidence validators before claiming completion.
- Never edit `.framework/` directly; it is generated from `framework.lock.json`.
- After changing a canonical workflow skill, update its deployed copy and run `./ff5 audit-skills`.

## Hard rules

1. Evidence before confidence — see the Prime Directive in `workflow/WORKFLOW_SOP.md`.
2. Never mutate a target repo outside the FF5 launcher, governance ledger, and lane/task-packet flow unless the user explicitly authorizes direct product work.
3. Never edit the primary source checkout after managed launch; use only the reported linked `target_repo`.
4. Never skip a stage, task, test, review, feature-doc, Teach, worktree closeout, or evidence gate without a written reason and explicit user approval recorded in the ledger.
5. Generated evidence goes to ignored folders (`.ff5-evidence/`, `/tmp/...`), never into git.
