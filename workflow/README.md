# Complete Coding Session Workflow

Open this folder before starting a coding session. Use `SESSION_CHECKLIST.md` as the executable checklist, `WORKFLOW_SOP.md` as the decision tree, and `SKILL_PLACEMENT_INDEX.md` as the taxonomy.

Skill references in these docs are stage paths (`1_ORCHESTRATE/task-lifecycle`, `7_REVIEW/frontend/bughunt-ui`). The Skill tool takes only the final segment: invoke `task-lifecycle`, `bughunt-ui`, etc.

## Required Entry Order

1. Run `./ff5 worktrees intake --target-repo <source-repo> --json`. If `uncompleted_tasks` is non-empty, show the list to the user and ask whether to resume one or start a new task; record the answer with `--user-decision`. (The SessionStart open-work radar surfaces the same unfinished work passively.)
2. Start product work with `./ff5 claude --target-repo <source-repo> --slice-id <id> --evidence-dir <dir>` or `--resume <id>`. The supplied path is a clean primary source; the returned managed `target_repo` linked checkout is the only place to build.
3. Read `SESSION_CHECKLIST.md`.
4. Read `WORKFLOW_SOP.md`.
5. Assign the lead agent from `Agents/agency-agents` before deep work starts.
6. Load only the numbered-stage skills and `Tools/` skills required by the decision tree.
7. Record evidence as each gate completes; record every waiver with both its reason and explicit user approval.
8. Run `node workflow/scripts/validate-evidence-artifacts.mjs <session-evidence-dir> --require <artifact-types>` before closeout when any required artifact schema applies.
9. After user acceptance and exact pushed-head proof, run `./ff5 worktrees close --target-repo <source-repo> --slice-id <id> --user-acceptance <reference> --confirm-teardown --json`; attach its `worktree-closeout.md` evidence.
10. Run `./ff5 governance check --ledger <session-governance.json>` before any completion claim.

## Contained Harness Entry

Use the contained-harness route when the session is a synthetic build, workflow trial, prototype, repo-less local app, or non-promoted experiment. Record the artifact path, dependency strategy, acceptance proof table, applicable product-class gates, required proof artifacts from `artifact-schemas/`, and warning classifications before claiming the harness is done.

Do not run product-readiness, mirror, or promote unless the harness will intentionally be merged into a AgentOS product repo. The contained closeout phrase is `local harness verified, not promoted`.

## Canonical Folder Roles

| Folder | Role |
|---|---|
| `1_ORCHESTRATE` | Session start, workspace safety, lifecycle evidence, product readiness, checkpoint decisions. |
| `2_RECALL` | Warm recall, vault Q&A, atlas checks. |
| `3_RESEARCH` | Source reading, prior art, claim verification. |
| `4_APPROACH` | Brainstorming, gauntlet, prototype-before-plan decisions. |
| `5_PLAN` | Task specs, slice plans, plan review, planning triage, roadmap verification. |
| `6_BUILD` | Controlled execution and TDD. |
| `7_REVIEW` | Code review, diagnosis, evidence collection, UI bughunt, click-path audit. |
| `8_DEPLOY` | End-to-end tests and promote gates. |
| `9_MEMORY` | Memory consolidation and integration. |
| `10_KNOWLEDGE` | Learning packets, feature docs, handbook/teach outputs, KB ingest. |
| `11_CLOSE` | Branch finish, mirror checks/application, handoff. |
| `artifact-schemas` | Required JSON proof shapes for browser validation, warning ledgers, Python/Node seams, product-class gate completion, and interrupted-run resume proof. |
| `scripts` | Local workflow validators and smoke tests, including evidence artifact validation. |
| `Tools` | Conditional domain skills only. |
| `Agents` | Specialist agents assigned before task execution. |

## Hard Rule

Do not skip from user request to code. The shortest valid path is:

`task-lifecycle -> memory-search -> plan -> plan-review -> execute -> code-review -> verification -> memory -> feature-doc/teach -> handoff -> governance check`

For contained-harness work, the shortest valid path is:

`task-lifecycle -> contained-harness decision -> memory-search or no-prior-art evidence -> plan with product-class gates -> plan-review -> execute -> code-review -> local verification artifacts -> gate completion -> memory -> learn/feature-doc/teach -> handoff -> governance check`
