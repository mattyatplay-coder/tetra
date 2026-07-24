# FuguFable5 Model Routing Decision Tree (extended for small open models)

Based on the Claude-only session checklist (Opus 4.6 fast/mech, 4.7 default, Fable5 high-stakes, Sonnet control).

Extended with capability_tier from task packets for small/medium open models (9-12B local or API like gemma, ornith, qwen).

## START: What is this step / task_class?

Q1. Is a specific model DICTATED by the step/packet/lane (control run / qualification / user)?
- YES → use it (e.g. Sonnet for named control, or specific small for test lane).
- NO ↓

Q2. Is the work purely MECHANICAL / tiny scope? (lookup, simple artifact write, existence check, triage, narrow test, mirror, repo housekeeping, small UI scaffold)?
- AND packet.capability_tier === "tiny-mechanical"
- AND small model qualified (passed tiny lane scorecard, has tier "small", capability_tiers includes "tiny-mechanical")
- YES → use qualified small open model (9-12B local/API: gemma-fable5-q6, ornith-1.0-9b-q6, qwen2.5-14b etc.)
  - Must use pre-generated Teach + executable .task-packet.json + verifier (from large model).
  - Must have discovery_evidence / memsearch grounding.
  - Strict sandbox: only allowed_files, validation_commands, success_criteria.
- NO ↓

Q3. Is it HIGH-STAKES, WIDE-OPEN, or HARD REASONING (gauntlet, mastermind, stubborn diagnose, architecture)?
- YES → Fable 5 (or equivalent high-intel)
- NO ↓

Q4. Does CORRECTNESS / low hallucination / tool-use / long-context / research / plan / review matter?
- YES / default → Opus 4.7 (or strong medium like qwen3-coder-30b)
- SECURITY OVERRIDE: never downgrade security (auth, payments, secrets, untrusted input) below 4.7 or Fable5.

## Small Model Tier Rules (9-12B open)

- Only "tiny-mechanical" packets/lanes.
- Pre-qualified via ff5 qualify-models / benchmark on tiny lanes (score >= threshold, no hallucinations, scope adherence).
- Always bounded by Teach contract + task packet (allowed/forbidden, validation, rollback).
- Grounding required: discovery_evidence from memsearch or 2_RECALL/3_RESEARCH.
- Results feed back to knowledge (positive/negative via autoresearch or run).
- In ff5: auto-select if tier matches and no model forced (see ff5-runtime, orchestrate).
- Never for broad feature, protected routes, GPU, secrets.

## Implementation Notes

- capability_tier and required_model_tier in task-packet.schema.json and packets.
- tier / capability_tiers in configs/models/models.json.
- Enforcement in ff5-runtime.mjs (tier check, auto small select for tiny).
- ff5-orchestrate.mjs similar auto for tiny task_class.
- Golden lane "tiny-mechanical" with rubric focused on scope, contract compliance, verification.
- Example packet in harness/task-packets/agentos/tiny-mechanical.task-packet.json (use with --task-packet).

Use only after the 5 foundations (executable Teach+verifiers, forced grounding, auto knowledge from loops, tiering, provenance).

Extend the Claude tree with small open branch for mechanical tiny when qualified.
