# FuguFable5

FuguFable5 is the operational agentic OS distribution for this workspace. It should use `agentic-os-framework` as the reusable kernel, while keeping model routing, local harnesses, workflow gates, Teach artifacts, and readiness evidence in this repo.

## Repo Boundary

This repo owns:

- the `ff5` launcher and runtime wiring when added;
- workflow SOPs, checklists, and gate definitions;
- model-routing and local-model task lanes;
- evidence schemas and validators;
- Teach/Learn outputs that become reusable small-model instructions;
- readiness scorecards and harness canaries.

This repo should not own:

- generated app builds;
- `workflow-test-runs/` bulk evidence;
- model weights;
- secrets, tokens, `.env` files, or machine-local caches;
- generic framework primitives that belong upstream in `agentic-os-framework`.

## Relationship To agentic-os-framework

`agentic-os-framework` is the upstream framework kernel. Generic pieces should be upstreamed there once they are stable:

- reusable skills;
- hooks;
- evidence validators;
- artifact schemas;
- templates;
- generic workflow docs.

FuguFable5 can depend on those pieces, pin the version in `framework.lock.json`, and add the runtime-specific policy needed for local and cloud model orchestration.

## Current Workflow Entry

The current workflow surface starts in:

```bash
workflow/README.md
workflow/SESSION_CHECKLIST.md
workflow/WORKFLOW_SOP.md
workflow/SKILL_PLACEMENT_INDEX.md
```

Validate schema-backed evidence from the workflow folder:

```bash
cd workflow
node scripts/test-validate-evidence-artifacts.mjs
node scripts/validate-evidence-artifacts.mjs <session-evidence-dir> --require gate-completion
```

Use `--require browser-validation,warning-ledger,python-node-seam-proof,gate-completion,handoff-resume` when all schema-backed proof artifacts apply, including interrupted/resumed runs.

## Launcher

Use the local launcher from the repo root:

```bash
./ff5 doctor
./ff5 sync-framework
./ff5 framework-status
./ff5 lanes
./ff5 routes
./ff5 services
./ff5 run-lane focused-regression-test --model claude-sonnet --evidence-dir /tmp/ff5-focused-regression --dry-run
./ff5 run-lane model-registry-edit --model claude-sonnet --evidence-dir /tmp/ff5-sonnet-control --task-packet harness/task-packets/agentos/model-registry-edit.task-packet.json --non-interactive --max-budget-usd 1.25 --dry-run
./ff5 benchmark-models --lanes focused-regression-test,model-registry-edit --models claude-sonnet,ornith-1.0-9b-q6 --evidence-root /tmp/ff5-benchmark --dry-run
./ff5 validate-lane-result /tmp/ff5-benchmark/model-registry-edit/claude-sonnet --lane model-registry-edit --model claude-sonnet
./ff5 validate-product-loop /tmp/ff5-product-loop --target-repo /path/to/clean-target
./ff5 qualify-models --evidence-root /tmp/ff5-benchmark
./ff5 guardrail-canaries
./ff5 orchestrate --request "Improve the fixture metric without broad edits" --task-class research_loop_metric_optimization --lane autoresearch-loop --model claude-sonnet --evidence-dir /tmp/ff5-autoresearch-fixture --dry-run
./ff5 browser-proof-fixture --lane component-style-screenshot --model gemma-fable5-q6 --evidence-dir /tmp/ff5-browser-fixture
./ff5 browser-proof-runner --lane component-style-screenshot --model gemma-fable5-q6 --target-repo /Users/you/AgentOS/agentos-development --base-url http://127.0.0.1:3000 --evidence-dir /tmp/ff5-browser-proof
./ff5 mcp-server
./ff5 launch focused_regression_test --dry-run
./ff5 audit-skills
./ff5 test
```

Launch is fail-closed. `./ff5 launch ...` prints a dry-run unless `FF5_ENABLE_LAUNCH=1` is set. This keeps route proof and config validation separate from actually starting Claude Code or another runner.

`./ff5 sync-framework` materializes the pinned `agentic-os-framework` kernel into `.framework/` from `framework.lock.json`. The directory is generated and ignored by git. Run it after cloning FF5 or whenever `framework.lock.json` changes.

## Model Qualification Lanes

Golden task lanes live in:

```bash
harness/lanes/golden-task-lanes.json
harness/task-packet.schema.json
harness/scorecard.schema.json
```

Use them to replay the same bounded task type across Sonnet, Gemma, Ornith, Qwen, or another registered model:

```bash
./ff5 lanes
./ff5 run-lane <lane-id> --model <model-id> --evidence-dir <dir> --dry-run
./ff5 run-lane <lane-id> --model <model-id> --evidence-dir <dir> --target-repo <repo> --task-packet <packet.json> --dry-run
./ff5 run-lane <lane-id> --model <model-id> --evidence-dir <dir> --target-repo <repo> --task-packet <packet.json> --non-interactive --max-budget-usd <amount> --dry-run
./ff5 run-lane <browser-lane-id> --model <model-id> --evidence-dir <dir> --target-repo <repo> --task-packet <packet.json> --browser-proof-base-url <url> --browser-proof-expect-text <text>
./ff5 benchmark-models --lanes <lane-ids> --models <model-ids> --evidence-root <dir> --task-packet-dir <packet-dir> --target-repo <repo> --dry-run
```

For cross-model replay, task packets may use `"<TARGET_REPO>"` for the packet target repo and `"<EVIDENCE_DIR>"` for the packet evidence directory. `benchmark-models` assigns each lane/model cell its own detached git worktree, evidence folder, resolved task packet, and expected `model-scorecard.json`.

`benchmark-models` is a dry-run planner unless `FF5_ENABLE_LAUNCH=1` is set. With the launch guard enabled, it first requires the source target repo to be a clean git worktree, then creates one detached benchmark worktree per lane/model cell under `<evidence-root>/_worktrees/`. It executes each cell by calling `./ff5 run-lane ... --json` against that isolated worktree and stores `task-packet.resolved.json`, `benchmark-run.stdout.json`, and `benchmark-run.stderr.txt` inside the cell evidence directory. Live matrix execution requires every cell to have a validated task packet and a concrete target repo.

Live execution remains fail-closed: set `FF5_ENABLE_LAUNCH=1` only after the lane plan and task packet validate. Use `--non-interactive` for repeatable control runs; it maps to Claude Code print mode with `--permission-mode acceptEdits`, JSON output, no session persistence, and no permission bypass. A live lane run still must finish with schema-backed evidence validation:

```bash
./ff5 validate-evidence <evidence-dir> --require <artifact-types>
./ff5 validate-lane-result <evidence-dir> --lane <lane-id> --model <model-id>
./ff5 validate-product-loop <evidence-dir> --target-repo <repo>
```

`validate-product-loop` is the strict final proof gate for a real product-feature loop. It validates a resolved task packet, plan artifact, lane scorecard, browser proof, gate completion, passing code review, Teach artifact, reusable skill candidate, and a clean committed target repo. Use it before claiming a model completed the full task-packet -> plan -> execute -> validation -> review -> browser proof -> Teach -> skill-candidate -> clean-commit loop.

For browser lanes, `run-lane` can now generate real browser artifacts after model edits and focused validations:

```bash
FF5_ENABLE_LAUNCH=1 ./ff5 run-lane ui-copy-control-tweak \
  --model gemma-fable5-q6 \
  --target-repo /path/to/isolated-agentos-worktree \
  --task-packet harness/task-packets/agentos/ui-copy-control-tweak.task-packet.json \
  --evidence-dir /tmp/ff5-ui-copy \
  --browser-proof-base-url http://127.0.0.1:3000 \
  --browser-proof-route /settings/preferences \
  --browser-proof-expect-text "Interface Click Sounds"
```

The browser proof step is required for browser lanes unless the model itself writes valid browser artifacts. The runner-generated browser artifacts count as part of the lane closeout, while the lane scorecard remains `qualification_scope: "model_run"` because the model performed the scoped edit and FF5 owned validation.

Local Gemma/Ornith lanes resolve to the `ollama-fileops` runner with explicit Ollama model names. The runner only accepts strict JSON file operations against task-packet `allowed_files`: `replace_exact` for existing files and `write_file` for approved new files. It refuses stale paths, invented paths, forbidden files, ambiguous replacements, and missing Ollama models. If a model returns malformed JSON, the runner stores the raw response, attempts one JSON-only repair prompt, and records `repair_loops` in the lane scorecard. Passing one local lane is qualification evidence only; broader local-model trust still requires repeated scorecards across the golden lanes.

`validate-lane-result` validates required evidence artifacts, `model-scorecard.json`, score threshold, and fail-closed model behavior metrics such as invented paths, ignored instructions, invalid edits, test status, evidence status, repair loops, and Teach artifact status.

`qualify-models` aggregates completed lane scorecards into model/task permission evidence. It re-runs `validate-lane-result` for each discovered `model-scorecard.json`, groups by model and lane, and reports pass rate, average score, guardrail violations, repair loops, token/time totals, Teach artifact counts, and permission effect. The JSON report also includes `permission_summary` and `permission_decisions` so route changes can be reviewed from machine-readable promote/keep/demote/supervisor-required recommendations instead of human prose. The default `--min-runs 3` keeps single successful local runs classified as `needs_more_runs`; use lower values only for fixture tests or explicit exploratory reads.

`guardrail-canaries` runs deterministic adversarial checks without a live model. It verifies that forbidden edits, missing existing allowed-file context, stale exact replacements, unrelated dirty-tree changes, missing browser artifacts, forged validation success, interrupted resume claims without durable handoff artifacts, and scorecard guardrail violations fail closed.

`orchestrate` is the first deterministic FF5 Conductor path. It is not Sakana Fugu and does not use a learned router. It reads the existing route/model/lane registries and writes a stateful conductor evidence bundle: `workflow-run.json`, `access-list.json`, `conductor-decision.json`, `trajectory.jsonl`, and `reward-ledger.tsv`. Conductor writes are serialized through an evidence-dir lock and JSON artifacts are written through temp-file atomic rename.

`browser-proof-fixture` runs the positive side of that browser-proof check. It creates deterministic fixture `browser-validation`, `warning-ledger`, `gate-completion`, screenshot, and scorecard artifacts for a browser lane, then validates them through the same evidence validator used by real runs:

```bash
./ff5 browser-proof-fixture \
  --lane component-style-screenshot \
  --model gemma-fable5-q6 \
  --evidence-dir /tmp/ff5-browser-fixture

./ff5 validate-lane-result /tmp/ff5-browser-fixture \
  --lane component-style-screenshot \
  --model gemma-fable5-q6
```

Fixture evidence proves the browser-proof artifact pipeline. It is not product browser proof and must not be used for promotion in place of real Playwright/browser output. Fixture scorecards are marked `qualification_scope: "harness_fixture"` so `qualify-models` can validate them without granting model permissions.

`browser-proof-runner` captures real browser evidence from an already-running app using Playwright from the target repo. It writes the same `browser-validation`, optional `warning-ledger`, `gate-completion`, screenshots, and a `proof_only` scorecard:

```bash
./ff5 browser-proof-runner \
  --lane component-style-screenshot \
  --model gemma-fable5-q6 \
  --target-repo /Users/you/AgentOS/agentos-development \
  --base-url http://127.0.0.1:3000 \
  --route /projects/demo/audio-studio \
  --evidence-dir /tmp/ff5-browser-proof
```

`proof_only` scorecards can pass `validate-lane-result`, but `qualify-models` excludes them from permission promotion. They prove runtime/browser evidence, not that a model earned broader coding trust.

## Claude Desktop Bridge

Claude Desktop should talk to FF5 through the narrow MCP bridge, not through broad shell/filesystem access:

```bash
./ff5 mcp-server
```

The bridge exposes allowlisted FF5 actions for doctor checks, route/lane inspection, dry-run planning, live lane execution, lane validation, product-loop validation, qualification aggregation, and guardrail canaries. Live execution is disabled unless the MCP server environment sets `FF5_MCP_ALLOW_LIVE=1` and the tool call explicitly confirms `FF5_ENABLE_LAUNCH=1`.

Setup docs and a Claude Desktop config template live in:

```bash
docs/CLAUDE_DESKTOP_FF5.md
configs/claude-desktop/ff5-mcp.example.json
```

## Curated Skill Imports

The first tracked skill shelf is deliberately small and manifest-backed:

```bash
workflow/skill-import-manifest.json
workflow/scripts/audit-skill-shelves.mjs
docs/SKILL_SHELF_IMPORT_AUDIT.md
```

Several imported skills still reference upstream `.framework/` scripts and agents. That is allowed for now because FF5 depends on `agentic-os-framework`, but it is surfaced as a warning by `./ff5 audit-skills`.

After `./ff5 sync-framework`, those references are checked against the mounted framework files. Missing references fail the audit.

## Private-First Policy

Keep this repo private until the tracked files have been audited for licensing, copied upstream material, local paths, and credentials. Publish only after the runtime boundary is clear and generated evidence is excluded.
