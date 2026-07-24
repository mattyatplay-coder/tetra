#!/usr/bin/env node
// ff5 advise — the Fugu stage router. Reads configs/routes/stage-routing.json,
// validates every referenced model against real registries (no hallucinated
// models), and emits the per-stage assignment table. With --slice-id it records
// the routing decision into the slice binder, satisfying the SOP's
// "record routing decision at Orchestrate" requirement mechanically.
//
// Usage:
//   node workflow/scripts/advise.mjs [--stage <name>] [--json]
//   node workflow/scripts/advise.mjs --slice-id <id>        # record to binder
//   node workflow/scripts/advise.mjs --stuck                # escalation protocol
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), "utf8"));

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1] ?? true;
};
if (args.includes("--help") || args.includes("-h")) {
  console.log("Usage: ff5 advise [--stage <name>] [--slice-id <id>] [--stuck] [--json]");
  process.exit(0);
}

const routing = read("configs/routes/stage-routing.json");
const registry = new Set(read("configs/models/models.json").models.map((m) => m.id));
const allowlist = new Set(routing.session_model_allowlist);

// Validate: fail loud on any model this file names that no registry knows.
const errors = [];
for (const [stage, s] of Object.entries(routing.stages)) {
  if (s.execution === "session" && !allowlist.has(s.model)) {
    errors.push(`stage '${stage}' names session model '${s.model}' not in session_model_allowlist`);
  }
  if (s.execution === "lane" && !registry.has(s.model)) {
    errors.push(`stage '${stage}' names lane model '${s.model}' not in configs/models/models.json`);
  }
}
for (const m of routing.lane_work.qualified_local_models) {
  if (!registry.has(m)) errors.push(`lane_work.qualified_local_models '${m}' not in configs/models/models.json`);
}
// MVM skill_overrides: subagent-dispatch tiers, validated against a fixed vocabulary
// (not session_model_allowlist — these are Agent-tool dispatch models, not session models).
const MVM_TIERS = { haiku: "claude-haiku-4-5", "sonnet-5": "claude-sonnet-5" };
const skillOverrides = Object.fromEntries(
  Object.entries(routing.skill_overrides ?? {}).filter(([k]) => k !== "description"),
);
for (const [skill, o] of Object.entries(skillOverrides)) {
  if (!MVM_TIERS[o.tier]) errors.push(`skill_overrides '${skill}' names unknown tier '${o.tier}'`);
  else if (o.model !== MVM_TIERS[o.tier]) errors.push(`skill_overrides '${skill}' model '${o.model}' does not match tier '${o.tier}'`);
}
if (errors.length) {
  console.error("FAIL stage-routing validation:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

if (args.includes("--stuck")) {
  console.log("FUGU ESCALATION (trigger: " + routing.escalation.trigger + ")");
  routing.escalation.protocol.forEach((p, i) => console.log(`  ${i + 1}. ${p}`));
  process.exit(0);
}

const only = flag("--stage");
const stages = only
  ? Object.fromEntries(Object.entries(routing.stages).filter(([k]) => k === only))
  : routing.stages;
if (only && !Object.keys(stages).length) {
  console.error(`advise: unknown stage '${only}'. Known: ${Object.keys(routing.stages).join(", ")}`);
  process.exit(64);
}

const table = Object.entries(stages).map(([stage, s]) => ({
  stage,
  model: s.model,
  effort: s.effort,
  specified_by: s.specified_by,
  why: s.why,
}));

const payload = {
  schema_version: "1.0.0",
  source: "configs/routes/stage-routing.json",
  validation: "PASS",
  assignments: table,
  skill_overrides: skillOverrides,
  lane_work: routing.lane_work,
  escalation: routing.escalation,
};

const sliceId = flag("--slice-id");
if (sliceId && sliceId !== true) {
  const dir = path.join(ROOT, ".gsd", "tasks", sliceId, "artifacts");
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, "model-routing.json");
  fs.writeFileSync(out, JSON.stringify(payload, null, 2) + "\n");
  console.log(`recorded: ${path.relative(ROOT, out)}`);
}

if (args.includes("--json")) {
  console.log(JSON.stringify(payload, null, 2));
} else {
  console.log("FUGU STAGE ROUTING (validated against model registries)");
  const w = Math.max(...table.map((r) => r.stage.length));
  for (const r of table) {
    console.log(`  ${r.stage.padEnd(w)}  ${r.model} @ ${r.effort.padEnd(6)} [${r.specified_by}] — ${r.why}`);
  }
  console.log(`  ${"mechanical".padEnd(w)}  bounded local lanes: ${routing.lane_work.qualified_local_models.join(", ")}`);
  console.log(`  ${"".padEnd(w)}  gates: ${routing.lane_work.description.split("Gates: ")[1] ?? routing.lane_work.description}`);
  for (const p of routing.lane_work.pending_qualification) {
    console.log(`  PENDING QUALIFICATION (do not route): ${p.model} — ${p.note}`);
  }
  const ov = Object.entries(skillOverrides);
  if (ov.length) {
    console.log(`  MVM SKILL OVERRIDES (subagent dispatch; ${ov.length} skills):`);
    for (const [skill, o] of ov) console.log(`    ${skill}: ${o.model} — ${o.why}`);
  }
  console.log(`  ESCALATION: ${routing.escalation.trigger} → ./ff5 advise --stuck`);
}
