# FF5-governed Claude Code build

Status: verified in the S61 working tree
Slice: `S61-ff5-governance-enforcement`
Ship date: 2026-07-12

## 1. What it does

This control-plane feature makes every product build begin in FuguFable5 while
requiring an explicit assigned target repository. It creates a per-session
ledger and checklist status view, prevents out-of-order completion, and refuses
to let an opted-in Claude session claim overall completion until Review, Memory,
Knowledge, and Close evidence all pass.

## 2. How it works

```text
user request
  -> ./ff5 claude --target-repo ... --slice-id ... --evidence-dir ...
  -> target realpath + session-governance.json + session-checklist.md
  -> Claude Code in FF5 with the target repo supplied by --add-dir
  -> ordered stage marks with evidence and approved waiver policy
  -> ./ff5 governance check
  -> Stop hook blocks an overall completion claim if the check fails
```

The command router is `ff5:52-76`. The launcher resolves the assigned repo,
initializes governance, and exports target context in
`workflow/scripts/ff5-claude-launcher.mjs:62-131`. The ledger defines the
eleven stages and their required evidence in
`workflow/scripts/ff5-session-governance.mjs:12-24,181-233,286-385`.

## 3. Default parameters

| Parameter | Default | Effect |
|---|---|---|
| `--target-repo` | Required; no default | Existing real directory that receives product work. |
| `--slice-id` | Required | Safe identifier for the session ledger. |
| `--evidence-dir` | Required | FF5-local session evidence location. |
| UI bughunt policy | `pending` | Review cannot complete until UI is tested or a user approves a narrow waiver. |
| Feature doc / Teach | `required` | Knowledge requires both unless the user approves an exception at session launch. |
| `AGENTOS_WORKSPACE` | Resolved target repo | Legacy lifecycle binders write `.gsd/` inside the assigned checkout. |
| `AGENTOS_VAULT` | Sibling `agentos-vault` directory | Default destination for durable project knowledge. |

## 4. Tuning for iterations

- Use `--ui-review required` for every rendered UI surface. Use
  `--ui-review waived` only with a scope-specific reason and explicit user
  approval reference.
- Keep feature-doc and Teach required. An undecided policy intentionally blocks
  closeout.
- For a copied checkout, pass the current local target path. Do not rewrite the
  workflow around an old MacBook path.
- For RunPod, model, routing, or UI work, retain the full eleven-stage route and
  create a domain-specific Teach after runtime proof. Never delegate research,
  planning, architecture, review, or security work to a small model.

## 5. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Launcher rejects a repo | Target does not exist or is not a directory. | Correct `--target-repo`; symlinks resolve to the canonical realpath. |
| Review cannot complete | UI policy is `pending` or code-review evidence is absent. | Run bughunt-ui or provide an approved non-UI waiver; save review evidence. |
| Knowledge cannot complete | Feature doc or Teach is missing. | Create both, emit the Teach contract, and run its verifier. |
| Closeout hook blocks a response | Ledger has incomplete stages. | Run `./ff5 governance check --ledger <path>` and finish its blockers. |
| Skill audit fails | A deployed skill drifted from canonical source. | Sync the exact `.claude/skills/<name>/SKILL.md` copy, then re-run the audit. |
| Test was not running | The old multi-file Node invocation passed scripts as arguments. | Use the current `./ff5 test`, which invokes each runner separately. |

## 6. Build/edit map

| Need | Start here |
|---|---|
| Add/change a stage or evidence rule | `workflow/scripts/ff5-session-governance.mjs` and `test-ff5-session-governance.mjs` |
| Change Claude session start | `workflow/scripts/ff5-claude-launcher.mjs` and its test |
| Change completion enforcement | `.claude/hooks/ff5-governance-closeout.sh` and its test |
| Change human workflow instructions | `CLAUDE.md`, `AGENTS.md`, `workflow/README.md`, `workflow/SESSION_CHECKLIST.md`, `workflow/WORKFLOW_SOP.md` |
| Add a governed skill | Update canonical source, deployed `.claude/skills` copy, import manifest, then run `./ff5 audit-skills` |

## 7. 🚀 Build-on potential — top 5

Ideas only, not roadmap commitments.

1. **Validated waiver command.** Reuses the policy matrix to permit a deliberate
   post-launch applicability decision. Effort: S.
2. **Schema-backed ledger validator.** Reuses the stable stage IDs and required
   markers for CI validation. Effort: S.
3. **Task-packet-to-ledger binding.** Reuses launcher target and ledger identity
   to prove a product change used its assigned repo. Effort: M.
4. **RunPod-to-UI Teach generator.** Reuses Stage 10's Teach contract to produce
   repeatable endpoint/model/UI onboarding manuals. Effort: M.
5. **Governance status panel.** Reuses `session-governance.json` for a visual
   view of incomplete evidence in long sessions. Effort: M.

## 8. Provenance

- Plan: `.gsd/plans/S61-ff5-governance-enforcement.md`
- Review: `.gsd/tasks/S61-ff5-governance-enforcement/artifacts/code-review.md`
- Verification: `.gsd/tasks/S61-ff5-governance-enforcement/artifacts/verification.md`
- Source baseline: `5a540e0b73304cfadd29014f74063d143cb177ca` plus the validated
  S61 working-tree change. No commit was created because the user did not ask.
