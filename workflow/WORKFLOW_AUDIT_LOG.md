# Workflow Field-Audit Log

Running log of bugs, gaps, and friction found while running WORKFLOW_SOP.md +
SESSION_CHECKLIST.md on real product sessions. Each session that exercises the
workflow appends a dated section. Statuses: `open` | `fixed` | `wontfix` | `superseded`.

Convention: sessions log findings in their evidence binder first
(`workflow-audit.md` or inside `orchestrate.md`), then mirror the durable items here.

---

## 2026-07-08 — S87-krea2-ingredients-character-sheet (planning session, §1–§5 only)

Source binder: `/Users/you/AgentOS/.gsd/tasks/S87-krea2-ingredients-character-sheet/artifacts/orchestrate.md`
Session shape: research → approach → plan → plan-review, build handed to Opus 4.7. Fable 5 session.

| # | Status | Finding | Suggested fix |
|---|---|---|---|
| F1 | open | Skill-registry ambiguity: SESSION_CHECKLIST references stage skills by path (`1_ORCHESTRATE/task-lifecycle`), but in a AgentOS session several of those names resolve to the AgentOS `.framework` mirrors, not the FuguFable5 originals. Which registry is authoritative when both exist is undefined. | Checklist preamble should state resolution order (product-workspace mirror wins / FuguFable5 wins / must match) and how to detect divergence. |
| F2 | open | §1 model-qualification checkboxes (`./ff5 lanes`, run-lane, benchmark, validate-lane-result) have no explicit N/A path; every non-qualification session re-derives that 4 boxes are skippable. | Group them under a single conditional heading: "Model-qualification sessions only — otherwise mark N/A once." |
| F3 | open | §5 requires naming artifact-schemas "for every matching surface" at PLAN time, but `validate-evidence-artifacts.mjs` can only validate artifacts that exist — a planning-only session has no mechanical check that its declared names are valid schema types. | Add a `--declare-only` mode to the validator (validates names against `artifact-schemas/*.schema.json` filenames without requiring instances), or split the checklist item into "declare at plan" / "validate at build". |
| F4 | open | §4 prototype checkbox is binary: a session that deliberately waives the prototype (feasibility already proven by shipped components) can only leave it unchecked — indistinguishable from "forgot". | Checklist items that are decisions (not actions) need a third state: `waived: <reason>` recorded in the binder. Same applies to §4 gauntlet. |
| F5 | open | `memory-search` relevance ranking rewarded a 3000+-line catch-all session-log over atomic notes: top hit for "ltx-2.3" and "ic-lora" was `sessions/session-log.md`, burying the two relevant teach notes. Match-count scoring scales with file length. | Normalize score by file length (density, not raw count), or exclude/downweight `sessions/` and `index/` catch-alls; long-term: vault hygiene rule that session logs are recall-opaque. |

Positive observations: the §5 acceptance-proof-table and product-class-gate declarations
forced the plan to pre-resolve two build-killing unknowns (LoRA weight-name crash,
trained-bucket vs shipped-preset mismatch) that plan-review then caught concretely —
the checklist earned its overhead this session.

---

## 2026-07-07 — S85-script-lab-character-editing (full loop, §1–§10)

Source binder: `/Users/you/AgentOS/.gsd/tasks/S85-script-lab-character-editing/artifacts/workflow-audit.md` (full detail there)
Session shape: complete slice — plan → build → review → bughunt → promote → ship (PR #59/#60). Fable 5 session.

| # | Status | Finding | Suggested fix |
|---|---|---|---|
| G1 | open | Binder location vs promote.sh disagree: `auto-slice.sh --init` writes the binder to the workspace root, `promote.sh --repo-path <worktree>` looks inside the worktree → hard BLOCK on every worktree slice. Worked around with a symlink. | promote.sh falls back to the workspace binder, or auto-slice.sh inits inside repo-path. |
| G2 | open | Stage-order deadlock: recipe runs `/promote` (Stage 8) before `milestone`/`user-review` marks (Stage 9), but Reality-Checker BLOCKs while those are pending — Stage 8 can never PASS first. | promote treats milestone/user_review as non-blocking, or the recipe reorders. |
| G3 | open | Artifact schemas are strict but example-free; reaching validator PASS took 3 blind iterations (const versions, status enums, object shapes, conditional required fields). | Ship one valid example artifact per schema next to the schema files. |
| G4 | open | `browser-validation.json` `method` enum too coarse for multi-step flows (reload → open → approve → read); steps got stuffed into `expected`. | Add a `steps` array or `compound` enum value. |
| G5 | open | Classifier outage at session start blocked non-allowlisted Bash ~2 min; allowlisted git/read + Write kept working; recovered on retry. Second observation of this failure mode; fail-closed confirmed, no data loss. | None needed (behaved correctly); log kept for trend tracking. |
| G6 | open | `session-close.sh --mode complete` is incompatible with GitHub squash-merge: rebases already-squashed commits onto main, locally re-merges + pushes a second copy, and `git checkout main` in the MAIN checkout — destructive when that checkout sits dirty on another branch (it did). | complete-mode should detect an already-merged PR (`gh pr view --json state`) and skip straight to worktree/branch cleanup. |
| G7 | open | Stage skills not registered as Skill() verbs in the product workspace; executed via `.framework` scripts + dispatched agents instead. Checklist wording assumes registration. Overlaps F1. | Same fix as F1; also register or drop `/ponytail-review` (referenced by §7 but not registered anywhere). |

Positive observations: decide-and-act gating stopped the line on both non-clean verdicts;
re-reviews reused the same reviewer agent via SendMessage (cheap, self-verifying);
browser-validation + click-path gates surfaced two real bugs before human review;
warning ledger absorbed review Mediums as typed deferrals instead of scope creep.

---

## Cross-session themes (as of 2026-07-08)

1. **Two-workspace split is the root of F1/F3/G1/G7:** the workflow's skills, schemas,
   and validators live in FuguFable5 while sessions run (and binders live) in product
   workspaces. Every path-coupled tool needs an explicit "workspace root vs workflow
   root" contract.
2. **Checklists need decision states, not just checkboxes** (F2/F4): N/A and
   waived-with-reason are different from unchecked, and audits can't distinguish them today.
3. **Validation exists only at the end of the pipe** (F3/G3): plan-time declarations and
   artifact authoring are both blind until the build-time validator runs. Shift-left:
   declare-only validation + schema examples.

## 2026-07-17 — S61-agentic-os-audit (full-framework audit + Tier 1 fixes)

Source binder: `.gsd/tasks/S61-agentic-os-audit/artifacts/audit-report.md` (13 findings F1–F13, 18-item fix plan).

- `fixed` — Stale `/Users/you/AgentOS` (capital V) and dead-username paths in living docs; teach packets provably propagated them into generated `target_repo` fields.
- `fixed` — SOP/README/checklist documented `node scripts/validate-evidence-artifacts.mjs` which 404s from repo root; corrected to `workflow/scripts/`.
- `fixed` — SESSION_CHECKLIST had 10 sections vs SOP's 11 stages; split Memory/Knowledge, renumbered Close to 11, added memory-receipt item; fixed SOP Handbook Rule misfiling memory-search/memory-atlas under 9_MEMORY.
- `fixed` — 5 of 11 manifest skills drifted between workflow/ canonical and .claude/skills/ deployed (drift was bidirectional); all 11 now byte-identical; created missing `5_PLAN/local-executor-contract.md` that canonical plan.md linked to.
- `fixed` — .framework mount behind framework.lock.json pin; synced to 6c6a861. Uncommitted researcher-agent AutoResearch edit captured to binder diff for upstreaming.
- `fixed` — `./ff5 test` died mid-suite: 6 runtime fixtures + shared canary fixture lacked now-required `discovery_evidence`; 2 test blocks hardcoded a dead machine-specific /var/folders path. Suite now exits 0 end-to-end; both guardrail canaries assert their real conditions.
- `fixed` — emit-teach-contract.mjs crashed with raw Node errors on 0 args/--help; usage guard added (64/0/66).
- `fixed` — `caveman@caveman` enabled in settings but not installed; installed at user scope from github.com/JuliusBrussee/caveman.
- `fixed` — .gitignore excluded all 11 workflow stage dirs and .claude/skills from git (zero history for the canonical skill library); narrowed — 256 files now tracked. `workflow/Agents/`, `workflow/Tools/` stay ignored pending license/provenance review.
- `open` — governance check validates by filename substring only (Tier 3 item 13); no session-start open-work radar (Tier 2 item 8); memory-search default CLAUDE_MEMORY_DIR nonexistent (Tier 2 item 9); /advisor = Fugu stage router to build (Tier 2 item 10); org-chart duplicate personas + memory/RunPod skill overlap (Tier 3 item 16); `.claude/agentic-os/readiness/` lives in FF5 though the path belongs to the target repo (CEO decision).
