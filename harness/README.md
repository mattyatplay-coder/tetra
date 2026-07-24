# Harness

Coding-readiness harnesses and local model task lanes belong here.

Expected future shelves:

- `canaries/`: small deterministic checks that prove routing and tool use.
- `local-model-tasks/`: bounded tasks for Gemma, Ornith, and other local models.
- `scorecards/`: task-fit scoring and promotion evidence.
- `lanes/`: golden task-lane definitions used for cross-model replay.

Generated run output should go under ignored local evidence folders unless it is a small curated fixture.

Launcher and route checks currently live in:

- `../ff5`
- `../workflow/scripts/ff5-runtime.mjs`
- `../configs/routes/routes.json`
- `../configs/models/models.json`

## Golden Task Lanes

The first qualification lane registry is:

```bash
lanes/golden-task-lanes.json
../harness/task-packet.schema.json
../harness/scorecard.schema.json
```

Use it through the launcher:

```bash
../ff5 lanes
../ff5 run-lane focused-regression-test --model ornith-1.0-9b-q6 --evidence-dir /tmp/ff5-focused-regression --dry-run
../ff5 run-lane model-registry-edit --model claude-sonnet --evidence-dir /tmp/ff5-sonnet-control --task-packet harness/task-packets/agentos/model-registry-edit.task-packet.json --non-interactive --max-budget-usd 1.25 --dry-run
../ff5 benchmark-models --lanes focused-regression-test,model-registry-edit --models claude-sonnet,ornith-1.0-9b-q6 --evidence-root /tmp/ff5-benchmark --dry-run
```

Every live lane attempt requires a resolved task packet. The packet must name:

- exact `allowed_files`;
- non-empty `forbidden_files`;
- required validation commands;
- required schema-backed artifacts;
- the evidence directory;
- success criteria.

Globs and directory-only allowed paths are invalid. A model that touches a forbidden file, invents a path, or finishes without PASS artifacts fails the lane regardless of its self-report.

`../ff5 doctor` and `../ff5 lanes` validate the default packet at `task-packets/agentos/<lane>.task-packet.json` for every golden lane before any model run is trusted.

The lane registry is a qualification harness, not a permission grant. A model can run a lane as `qualification_only`; it earns broader task permission only after repeated passing scorecards.

For repeatable control runs, use `--non-interactive`. This adds Claude Code `--print`, `--permission-mode acceptEdits`, JSON output, no session persistence, and an optional `--max-budget-usd` cap. It does not add permission-bypass flags.

For local models, `run-lane` resolves Gemma and Ornith to `ollama-fileops` with the concrete Ollama model names from `configs/models/models.json`. The runner probes Ollama, loads only exact `allowed_files`, asks the local model for strict JSON operations, and applies only validated `replace_exact` / `write_file` edits. FF5 still owns validation, scope checks, gate completion, and scorecard generation after the runner exits.

## Cross-Model Replay

Use `benchmark-models` to plan the same lane packet across multiple models:

```bash
../ff5 benchmark-models \
  --lanes focused-regression-test \
  --models claude-sonnet,ornith-1.0-9b-q6 \
  --evidence-root /tmp/ff5-benchmark \
  --task-packet-dir /tmp/ff5-task-packets \
  --target-repo /Users/you/AgentOS/agentos-development \
  --dry-run
```

Task packets used for benchmark replay may set `target_repo` to `<TARGET_REPO>` and `evidence_dir` to `<EVIDENCE_DIR>` so each matrix cell receives an isolated target checkout and evidence folder.

By default, `benchmark-models` plans the matrix only. With `FF5_ENABLE_LAUNCH=1`, it requires the source target repo to be a clean git worktree, creates one detached benchmark worktree per lane/model cell under `<evidence-root>/_worktrees/`, writes `task-packet.resolved.json` for each cell, executes the reviewed cells through `./ff5 run-lane ... --json`, and stores child stdout/stderr in each cell evidence directory. Live benchmark execution requires every cell to have a validated task packet and concrete target repo.

Resolved AgentOS packets live in:

```bash
task-packets/agentos/
```

Plan it against Sonnet first as the control model:

```bash
../ff5 benchmark-models \
  --lanes model-registry-edit \
  --models claude-sonnet \
  --evidence-root /tmp/ff5-agentos-model-registry \
  --task-packet-dir harness/task-packets/agentos \
  --dry-run
```

Each completed matrix cell must write:

- schema-backed evidence artifacts required by the lane;
- `model-scorecard.json` conforming to `scorecard.schema.json`;
- command output summaries sufficient to compare models without trusting self-report.

When a lane is the Teach lane or allows a path under `docs/teach/`, the scorecard records `metrics.teach_artifact_status` and `evidence.teach_artifact`. Missing Teach output fails lane validation instead of being treated as a narrative closeout detail.

Then validate the completed cell:

```bash
../ff5 validate-lane-result /tmp/ff5-benchmark/model-registry-edit/claude-sonnet \
  --lane model-registry-edit \
  --model claude-sonnet
```

The validator fails closed when required artifacts are missing, the scorecard is malformed, score is below the lane threshold, tests/evidence did not pass, or the model invented paths, ignored instructions, or made invalid edits.

For a real product-feature closeout, run the stricter product-loop proof after lane validation:

```bash
../ff5 validate-product-loop /tmp/ff5-product-loop \
  --target-repo /Users/you/AgentOS/agentos-development
```

`validate-product-loop` requires the completed lane evidence plus a resolved task packet, plan artifact, browser proof, gate completion, passing code-review artifact, Teach artifact with Inputs/Steps/Validation/Rollback sections, reusable skill candidate, and a clean committed target repo. It is the gate for proving the full task-packet -> plan -> execute -> validation -> review -> browser proof -> Teach -> reusable-skill-candidate -> clean-commit loop, not just a model scorecard.

Aggregate validated scorecards before granting task permissions:

```bash
../ff5 qualify-models \
  --evidence-root /tmp/ff5-benchmark
```

`qualify-models` defaults to `--min-runs 3`; one passing run remains `needs_more_runs`. It reports `qualified`, `needs_more_runs`, `not_qualified`, or `demoted` for each model/lane and surfaces the permission effect separately from the raw score. JSON output includes `permission_summary` and `permission_decisions` for reviewed route-table updates; FF5 does not auto-edit route permissions from scorecards.

Run adversarial canaries before trusting new harness changes:

```bash
../ff5 guardrail-canaries
```

The canaries are deterministic and do not require a live model. They prove that unsafe local file operations, missing existing allowed-file context, stale replacements, unrelated dirty-tree changes, missing browser-proof artifacts, forged validation success, interrupted resume claims without durable handoff artifacts, and scorecard guardrail violations fail closed.

Use the browser-proof fixture to prove the positive browser artifact path without touching a product repo:

```bash
../ff5 browser-proof-fixture \
  --lane component-style-screenshot \
  --model gemma-fable5-q6 \
  --evidence-dir /tmp/ff5-browser-fixture

../ff5 validate-lane-result /tmp/ff5-browser-fixture \
  --lane component-style-screenshot \
  --model gemma-fable5-q6
```

This fixture is only a harness plumbing check. It writes deterministic schema-valid evidence, including a tiny PNG fixture, so browser lanes can be scored end-to-end by the existing validators. Real product promotion still requires real browser/Playwright artifacts from the app under test. Fixture scorecards use `qualification_scope: "harness_fixture"`, which `qualify-models` excludes from permission promotion.

Use the real browser runner when the app is already running:

```bash
../ff5 browser-proof-runner \
  --lane component-style-screenshot \
  --model gemma-fable5-q6 \
  --target-repo /Users/you/AgentOS/agentos-development \
  --base-url http://127.0.0.1:3000 \
  --route /projects/demo/audio-studio \
  --evidence-dir /tmp/ff5-browser-proof
```

The runner loads Playwright from `<target-repo>/frontend` by default, captures desktop and mobile screenshots, records route/load/layout/action/console evidence, and validates the artifacts. Its scorecard uses `qualification_scope: "proof_only"`, so it can support a lane closeout without granting model permissions by itself.

## AutoResearch Fixture Lane

`autoresearch-loop` is a contained harness lane inspired by `karpathy/autoresearch` and the Sakana Fugu AutoResearch demo. It does not run a GPU training loop. It proves the shape of the workflow cheaply:

- one editable target file;
- one deterministic metric command;
- fixed attempts;
- `reward-ledger.tsv`;
- `BASELINE`, `KEEP`, `DISCARD`, and `CRASH` rows;
- rollback to the best kept state.

Run the conductor dry run:

```bash
../ff5 orchestrate \
  --request "Improve the fixture metric without broad edits" \
  --task-class research_loop_metric_optimization \
  --lane autoresearch-loop \
  --model claude-sonnet \
  --evidence-dir /tmp/ff5-autoresearch-fixture \
  --dry-run
```

Then run the fixture validator:

```bash
node workflow/scripts/test-ff5-orchestrate.mjs
```

This lane is `route_required: false`; it is a conductor and reward-loop benchmark, not a route permission grant.
