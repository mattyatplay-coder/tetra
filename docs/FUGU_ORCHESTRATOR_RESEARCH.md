# FF5 Fugu-Style Orchestrator Research

Date: 2026-07-01

Status: research-to-plan handoff

## Claim Boundary

FF5 is not Sakana Fugu yet.

Sakana Fugu is a learned model orchestrator exposed as a single model interface. It dynamically decides which worker models to involve, what subtasks they receive, how intermediate outputs are shared, and how the final answer is synthesized. FF5 currently has a scorecard-backed static router, workflow SOP, model registry, task lanes, artifact schemas, validators, and Teach/Learn closeout. Those are the right ingredients for a Fugu-style system, but they are not a trained learned conductor.

The honest near-term target is:

> FF5 can become a Fugu-style orchestrator by turning its existing workflow, route registry, lane evidence, and scorecards into a stateful deterministic conductor.

## Source Anchors

| Source | What it contributes | FF5 interpretation |
|---|---|---|
| Sakana Fugu technical report, arXiv 2606.21228 | Learned orchestration, worker selection, Fugu vs Fugu-Ultra, end-to-end optimization on agentic coding tasks, function-call ownership, intra-workflow isolation, shared memory. | Build a stateful conductor first; train or adapt later only after we collect enough trajectories. |
| `SakanaAI/fugu` README | Fugu is delivered as a single model interface through Sakana API and can be launched through Codex via `codex-fugu`. | Do not claim their repo contains a reusable local learned router. It is mainly config, launcher, and demo material. |
| `SakanaAI/fugu/scripts/codex-fugu` | Launcher wraps Codex profile `fugu`, manages state, notices, version checks, and config updates. | Useful launcher hygiene pattern, not the orchestration brain. |
| `SakanaAI/fugu/demos/autoresearch` | AutoResearch evidence package: fixed-budget experimental loop, `results.tsv`, keep/discard/crash, final `train.py`, `run.log`. | Use this as FF5's first research-loop benchmark pattern and conductor replay lane. |
| Karpathy/autoresearch | Agent edits one target file, runs a fixed compute budget, records metric improvement, keeps improvements and reverts failures. | Adopt metric-ledger discipline for FF5 conductor tasks before trying broad autonomous coding. |
| FF5 `README.md` | Existing launcher, lane replay, evidence validation, model qualification, product-loop validation. | FF5 already has the substrate needed for deterministic orchestration. |
| FF5 `configs/routes/routes.json` | Static route table and global gates. It explicitly says `not_sakana_fugu_runtime: true`. | Keep this honesty flag until a real conductor exists and is proven. |
| FF5 `harness/lanes/golden-task-lanes.json` | Golden task lanes and scoring rubrics. | Treat lanes as worker-capability training/eval data. |
| FF5 `workflow/WORKFLOW_SOP.md` | Human-readable lifecycle decision tree. | Convert this into a machine-readable conductor graph. |

## What Sakana Fugu Teaches Us

### 1. Routing must be learned or proven from outcomes

Fugu does not route from vibes. Its routing behavior is trained from measured worker performance and later optimized on end-to-end agentic tasks involving repository context, tool calls, execution feedback, editing, and final success.

FF5 equivalent:

- Every model permission must come from repeated lane scorecards.
- A model that passes one lane should not inherit another lane.
- Route changes must be derived from `qualify-models` output, not prose.
- Terminal reward should include validation, scope discipline, repair loops, Teach artifact quality, and clean closeout.

### 2. Workflow state is the core product

Fugu-Ultra must know which worker emitted each tool call, where that worker sits in the current workflow, which prior outputs it may see, and what shared memory is safe across workflows.

FF5 equivalent:

- Every orchestrated run needs a `workflow-run.json`.
- Every step needs a model, agent role, allowed context, allowed files, required artifacts, and stop condition.
- Subagents should not see each other's raw tool trajectories unless the access list permits it.
- Shared memory should be summarized, cited, and attached as a controlled input, not a transcript dump.

### 3. Fugu's public repo gives launcher and demo patterns, not the router internals

The public `codex-fugu` script is useful for:

- fail-soft launch behavior;
- profile-based runner invocation;
- config version checks;
- state files for launch decisions;
- backing up and protecting config.

It does not give us a reusable learned conductor implementation.

FF5 should borrow launcher hygiene and demo methodology, not pretend the internal Sakana orchestration code is available.

### 4. AutoResearch gives FF5 a serious conductor benchmark

The AutoResearch demo is valuable because it is not a one-shot code task. It is a loop:

1. propose a change;
2. edit a constrained file;
3. run a deterministic budgeted command;
4. read a scalar metric;
5. keep if improved;
6. discard if worse or crashed;
7. append the result to a ledger.

This maps cleanly to FF5's end goal: small or specialized models can do useful work only when the harness owns scope, validation, rollback, and reward.

## Proposed FF5 Deterministic Conductor

The first conductor should be deterministic and auditable.

It should not use a learned neural router, not mutate `configs/routes/routes.json`, and not broaden local-model permissions. It should produce a conductor plan and run ledger from current registries and scorecards.

### Inputs

- User request.
- `workflow/WORKFLOW_SOP.md`.
- `configs/models/models.json`.
- `configs/routes/routes.json`.
- `harness/lanes/golden-task-lanes.json`.
- `harness/task-packet.schema.json`.
- `harness/scorecard.schema.json`.
- Existing scorecard evidence from completed lane runs.
- Optional memory-search results and Teach artifacts.

### Outputs

- `workflow-run.json`: the orchestrated stage graph.
- `access-list.json`: what each model/agent may see.
- `conductor-decision.json`: why the chosen model/agent/stage path was selected.
- `trajectory.jsonl`: append-only event log for model calls, tool calls, validation, repair loops, and closeout.
- `reward-ledger.tsv`: AutoResearch-style scalar ledger for repeated attempts.
- Existing FF5 artifacts: task packet, scorecard, browser validation, warning ledger, gate completion, Teach artifact, handoff.

### Workflow Graph

The conductor should translate a task into steps like:

| Step | Purpose | Model/agent choice | Required evidence |
|---|---|---|---|
| classify | Determine task class, risk, repo, and lane. | Deterministic rules first. Strong model only if ambiguous. | `conductor-decision.json` |
| recall | Retrieve prior art. | Memory-search/vault only. | cited recall summary |
| plan | Create slice/task packet. | Sonnet/Qwen unless lane permits local. | plan artifact |
| execute | Make scoped edits. | Lane-qualified model only. | task packet, changed files |
| validate | Run focused proof. | Harness-owned command. | validation output |
| review | Code/reality review. | Strong reviewer or deterministic validators. | review artifact |
| reward | Score attempt. | Harness-owned. | scorecard and reward row |
| teach | Convert verified work into reusable instruction. | Teach skill. | Teach artifact |
| close | Handoff and route permission decision. | Harness-owned. | gate completion, handoff |

### Access List Policy

Each step should declare:

- `inputs`: exact files, memory snippets, prior outputs, and task packet fields the step may read.
- `hidden_from_worker`: prior raw transcripts and unrelated tool calls.
- `shared_memory`: summarized and cited facts from completed prior workflows.
- `write_scope`: exact files or evidence directories the step may write.

This is the FF5 version of Fugu-Ultra's intra-workflow isolation plus persistent shared memory.

## AutoResearch Adaptation For FF5

We should kill two birds with one stone by making AutoResearch the first non-trivial conductor benchmark.

### Phase A: AutoResearch Pattern Without GPU

Build a local deterministic fixture that copies the AutoResearch loop shape without requiring a real H100 training run.

Example fixture:

- target file: `harness/autoresearch-fixture/train.py` or a tiny JS/Python scoring function;
- metric command: deterministic script returns `score` or `loss`;
- ledger: `results.tsv` with `attempt`, `commit_or_patch_id`, `metric`, `status`, `description`;
- policy: keep lower metric, discard worse, mark crashes;
- max attempts: 3 to 5 for local validation.

This proves conductor state, keep/revert, score capture, and repair behavior cheaply.

### Phase B: Real Karpathy/autoresearch Compatibility

After Phase A passes, add compatibility docs/scripts for the actual upstream AutoResearch repo:

- clone/setup instructions;
- target file restrictions;
- fixed budget;
- expected `results.tsv` columns;
- command output parsing for `val_bpb`;
- GPU/runtime requirements;
- evidence folder layout compatible with the Sakana demo.

This should be a contained harness route, not product promotion.

### Phase C: Conductor Replay Lane

Add a new lane:

- `id`: `autoresearch-loop`
- `task_class`: `research_loop_metric_optimization`
- required artifacts:
  - `gate-completion`
  - `warning-ledger`
  - `python-node-seam-proof` if Node launches Python
  - `reward-ledger.tsv`
  - `trajectory.jsonl`
- promotion rule:
  - local models can only run fixture-level attempts until they pass repeated scorecards;
  - real GPU AutoResearch requires supervised high-capability model until proven otherwise.

## Risks

| Risk | Mitigation |
|---|---|
| We accidentally claim FF5 is real Sakana Fugu. | Keep `not_sakana_fugu_runtime: true` until a validated conductor exists. |
| We overbuild a learned router before data exists. | Start deterministic and collect trajectories. |
| AutoResearch becomes expensive or slow. | Use fixture loop first; real GPU loop is optional later. |
| Local models exploit or fake metrics. | Harness owns metric command, ledger, git diff, and validation; model self-report is ignored. |
| Context sharing collapses worker independence. | Access lists define exact prior outputs visible to each step. |
| Route permissions drift from evidence. | Route updates require `qualify-models` and reviewed scorecards. |

## Recommended Next Slice

Build the deterministic FF5 Conductor foundation:

1. Add conductor schemas.
2. Add a dry-run `ff5 orchestrate` command.
3. Generate `workflow-run.json`, `access-list.json`, and `conductor-decision.json` from existing FF5 registries.
4. Add an AutoResearch-style fixture lane and reward ledger.
5. Validate the conductor without changing route permissions.

Success means FF5 can take a user request and produce an inspectable, stateful workflow graph with model/agent assignments and required evidence. It does not mean FF5 has learned routing yet.
