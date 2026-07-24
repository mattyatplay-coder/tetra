---
name: advisor
description: The Fugu model router. Use at Orchestrate to assign each workflow stage to the model/effort best suited for it (recorded in the binder), and whenever work is stuck — two failed attempts or a blocked stage — to run the escalation protocol instead of retrying blind. Wraps ./ff5 advise; routing lives in configs/routes/stage-routing.json.
status: working
---

# advisor — the Fugu stage router

The "fugu" in FuguFable5: appoint an orchestrator, then hand each workflow
stage to the model best suited to carry it out efficiently.

## When to use

- At Orchestrate for every governed slice — the SOP requires a recorded
  routing decision there; this skill produces it mechanically.
- When the same problem has resisted **two attempts**, or a lifecycle stage is
  blocked — run the escalation protocol instead of retrying blind.
- When deciding whether a bounded mechanical task may go to a local model.

## When NOT to use

- Mid-stage on work that is progressing — routing churn wastes more than it
  saves.
- To route lane work around the tiny-mechanical gates (Teach + packet +
  verifier + discovery_evidence). The router never overrides those gates.
- To hand anything to a model in `pending_qualification` — qualification
  comes first, no exceptions.

## Recipe

### Mode 1 — route (at Orchestrate)

```bash
./ff5 advise --slice-id <slice-id>
```

Validates every model name against the real registries (session allowlist +
`configs/models/models.json` — no hallucinated models), prints the per-stage
assignment table, and records `model-routing.json` into the slice binder.
That artifact IS the routing decision the SOP requires — reference it.

Apply the table:

1. **Session stages** (research, plan, build, review, …): if the current
   session model/effort does not match the assignment, tell the CEO in one
   line which stage wants which tier (e.g. "plan-review wants Opus xhigh;
   we're on medium — switch or accept?"). Never silently run an
   oversight-tier stage (brainstorm, gauntlet, plan, plan-review,
   code-review, inspection, knowledge) on a lower tier.
2. **Mechanical lane work**: route ONLY through the lane machinery
   (tiny-mechanical packet + pre-generated Teach + emitted
   `.task-packet.json` + verifier + `discovery_evidence`). `./ff5 advise`
   lists the qualified local models.
3. Single-stage lookup: `./ff5 advise --stage code-review`. JSON: `--json`.

### Mode 2 — stuck (escalation)

```bash
./ff5 advise --stuck
```

Then literally:

1. Stop repeating the failing approach.
2. Consult the **fable-advisor agent** (installed plugin; read-only
   second-opinion on the most capable model) with: the decision, the
   constraints, the options considered, and both failure attempts. It
   returns a verdict plus the deciding risk — it never implements.
3. If the stage was running below the oversight tier, escalate it (Opus
   xhigh, or Fable for the hardest reasoning) and record the re-route in the
   binder with a one-line reason.

### Changing the routing

Edit `configs/routes/stage-routing.json` (CEO approval for
`specified_by: ceo` rows). `./ff5 advise` fails loud if an edit names a model
no registry knows. To add a local model (e.g. DeepSeek-R1-0528-Qwen3-8B):
qualify it through `./ff5 qualify-models` lanes, add it to
`configs/models/models.json`, then move it out of `pending_qualification`.
