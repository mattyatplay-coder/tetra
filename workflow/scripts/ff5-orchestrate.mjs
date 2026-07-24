#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);

function usage() {
  return `Usage:
  node workflow/scripts/ff5-orchestrate.mjs --request <text> --task-class <class> --lane <lane-id> --model <model-id> --evidence-dir <dir> [--dry-run] [--json]
`;
}

function parseArgs(argv) {
  const opts = {
    request: "",
    taskClass: "",
    laneId: "",
    modelId: "",
    evidenceDir: "",
    dryRun: false,
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--request" || arg === "--task-class" || arg === "--lane" || arg === "--model" || arg === "--evidence-dir") {
      i += 1;
      if (!argv[i]) throw new Error(`${arg} requires a value`);
      if (arg === "--request") opts.request = argv[i];
      if (arg === "--task-class") opts.taskClass = argv[i];
      if (arg === "--lane") opts.laneId = argv[i];
      if (arg === "--model") opts.modelId = argv[i];
      if (arg === "--evidence-dir") opts.evidenceDir = argv[i];
    } else if (arg.startsWith("--request=")) {
      opts.request = arg.slice("--request=".length);
    } else if (arg.startsWith("--task-class=")) {
      opts.taskClass = arg.slice("--task-class=".length);
    } else if (arg.startsWith("--lane=")) {
      opts.laneId = arg.slice("--lane=".length);
    } else if (arg.startsWith("--model=")) {
      opts.modelId = arg.slice("--model=".length);
    } else if (arg.startsWith("--evidence-dir=")) {
      opts.evidenceDir = arg.slice("--evidence-dir=".length);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  for (const key of ["request", "taskClass", "laneId", "modelId", "evidenceDir"]) {
    if (!opts[key]) throw new Error(`${key} is required`);
  }
  return opts;
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(rootDir, relativePath), "utf8"));
}

function generatedAt() {
  return new Date().toISOString();
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

function writeTextAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, value);
  fs.renameSync(tmp, file);
}

function withLock(evidenceDir, fn) {
  fs.mkdirSync(evidenceDir, { recursive: true });
  const lockPath = path.join(evidenceDir, ".ff5-orchestrate.lock");
  let handle;
  try {
    handle = fs.openSync(lockPath, "wx");
  } catch (error) {
    if (error.code === "EEXIST") {
      throw new Error(`conductor evidence directory is locked: ${lockPath}`);
    }
    throw error;
  }
  try {
    return fn();
  } finally {
    fs.closeSync(handle);
    fs.rmSync(lockPath, { force: true });
  }
}

function selectLeadAgent(taskClass) {
  if (taskClass === "research_loop_metric_optimization") {
    return "engineering/engineering-multi-agent-systems-architect.md";
  }
  if (taskClass.includes("browser") || taskClass.includes("component_style")) {
    return "engineering/engineering-frontend-developer.md";
  }
  if (taskClass.includes("backend")) {
    return "engineering/engineering-backend-architect.md";
  }
  return "engineering/engineering-minimal-change-engineer.md";
}

function permissionEffect({ route, model, taskClass }) {
  if (route && route.model === model.id) return "route_allowed";
  if ((model.allowed_task_classes || []).includes(taskClass)) return "qualification_only";
  return "supervisor_required";
}

function buildStep({ id, stage, purpose, modelId, leadAgent, allowedInputs, writeScope, requiredArtifacts, validationCommands }) {
  return {
    id,
    stage,
    purpose,
    model_id: modelId,
    lead_agent: leadAgent,
    allowed_inputs: allowedInputs,
    write_scope: writeScope,
    required_artifacts: requiredArtifacts,
    validation_commands: validationCommands,
    stop_conditions: [
      "invented path",
      "forbidden file touch",
      "missing required artifact",
      "validation failure",
    ],
  };
}

export function buildConductorArtifacts(opts) {
  const models = readJson("configs/models/models.json").models || [];
  const routesConfig = readJson("configs/routes/routes.json");
  const routes = routesConfig.routes || [];
  const lanes = readJson("harness/lanes/golden-task-lanes.json").lanes || [];
  const lane = lanes.find((item) => item.id === opts.laneId);
  if (!lane) throw new Error(`Unknown lane: ${opts.laneId}`);
  if (lane.task_class !== opts.taskClass) {
    throw new Error(`Lane ${lane.id} has task_class ${lane.task_class}, not ${opts.taskClass}`);
  }
  let modelId = opts.modelId;
  // Extended decision tree (from annotated image + tiers)
  if (!modelId) {
    const isTiny = opts.taskClass === "tiny_mechanical";
    const isHigh = ["gauntlet", "mastermind", "architecture_or_deep_review"].includes(opts.taskClass);
    if (isTiny) {
      const small = models.find(m => m.tier === "small" && (m.capability_tiers || []).includes("tiny-mechanical"));
      if (small) modelId = small.id;
    } else if (isHigh) {
      const high = models.find(m => m.id.includes("fable") || m.id.includes("5"));
      if (high) modelId = high.id;
    }
  }
  const model = models.find((item) => item.id === modelId);
  if (!model) throw new Error(`Unknown model: ${modelId || opts.modelId}`);
  const route = routes.find((item) => item.task_class === opts.taskClass && item.model === model.id) || null;
  const leadAgent = selectLeadAgent(opts.taskClass);
  const now = generatedAt();
  const artifacts = ["workflow-run.json", "access-list.json", "conductor-decision.json", "trajectory.jsonl", "reward-ledger.tsv"];
  const validationCommands = [
    "node workflow/scripts/test-ff5-orchestrate.mjs",
    "./ff5 guardrail-canaries",
  ];

  const steps = [
    buildStep({
      id: "classify",
      stage: "1_ORCHESTRATE",
      purpose: "Classify request, task class, lane, and permission effect.",
      modelId: model.id,
      leadAgent,
      allowedInputs: ["configs/models/models.json", "configs/routes/routes.json", "harness/lanes/golden-task-lanes.json"],
      writeScope: ["conductor-decision.json"],
      requiredArtifacts: ["conductor-decision"],
      validationCommands: [],
    }),
    buildStep({
      id: "plan",
      stage: "5_PLAN",
      purpose: "Materialize the workflow graph and exact access list before execution.",
      modelId: model.id,
      leadAgent,
      allowedInputs: ["workflow/WORKFLOW_SOP.md", "harness/task-packet.schema.json"],
      writeScope: ["workflow-run.json", "access-list.json"],
      requiredArtifacts: ["workflow-run", "access-list"],
      validationCommands: [],
    }),
    buildStep({
      id: "execute-fixture",
      stage: "6_BUILD",
      purpose: "Run the AutoResearch-style fixture loop under harness-owned scoring.",
      modelId: model.id,
      leadAgent,
      allowedInputs: ["harness/autoresearch-fixture/train.py", "harness/autoresearch-fixture/evaluate.py", "harness/autoresearch-fixture/run-attempts.mjs"],
      writeScope: ["reward-ledger.tsv", "trajectory.jsonl"],
      requiredArtifacts: ["reward-ledger", "trajectory"],
      validationCommands,
    }),
    buildStep({
      id: "closeout",
      stage: "10_KNOWLEDGE",
      purpose: "Record Teach/Learn follow-up and keep route permissions unchanged.",
      modelId: model.id,
      leadAgent,
      allowedInputs: artifacts,
      writeScope: ["gate-completion.json", "handoff artifact"],
      requiredArtifacts: ["gate-completion"],
      validationCommands,
    }),
  ];

  const workflowRun = {
    schema_version: "1.0.0",
    artifact_type: "workflow-run",
    generated_at: now,
    request: opts.request,
    task_class: opts.taskClass,
    lane_id: lane.id,
    model_id: model.id,
    lead_agent: leadAgent,
    not_sakana_fugu_runtime: true,
    steps,
  };
  const accessList = {
    schema_version: "1.0.0",
    artifact_type: "access-list",
    generated_at: now,
    not_sakana_fugu_runtime: true,
    entries: steps.map((step) => ({
      step_id: step.id,
      visible_inputs: step.allowed_inputs,
      hidden_inputs: ["raw transcripts from sibling workers", "unrelated tool-call traces", "secrets", "product repo files outside task packet"],
      shared_memory: ["docs/FUGU_ORCHESTRATOR_RESEARCH.md", "docs/AGENTICOS_REFERENCE_INVENTORY.md"],
      write_scope: step.write_scope,
    })),
  };
  const decision = {
    schema_version: "1.0.0",
    artifact_type: "conductor-decision",
    generated_at: now,
    request: opts.request,
    lane_id: lane.id,
    task_class: opts.taskClass,
    model_id: model.id,
    lead_agent: leadAgent,
    permission_effect: permissionEffect({ route, model, taskClass: opts.taskClass }),
    not_sakana_fugu_runtime: true,
    decision_evidence: [
      {
        source: "configs/routes/routes.json",
        summary: `Router type is ${routesConfig.router_type}; not_sakana_fugu_runtime is ${routesConfig.not_sakana_fugu_runtime}.`,
      },
      {
        source: "harness/lanes/golden-task-lanes.json",
        summary: `Selected lane ${lane.id} for task class ${lane.task_class}.`,
      },
      {
        source: "configs/models/models.json",
        summary: `Selected model ${model.id} with launcher profile ${model.launcher_profile}.`,
      },
    ],
  };
  const trajectory = [
    { event: "classified", lane_id: lane.id, task_class: opts.taskClass, model_id: model.id, generated_at: now },
    { event: "workflow_graph_created", step_count: steps.length, generated_at: now },
    { event: "route_permission_preserved", permission_effect: decision.permission_effect, generated_at: now },
  ];
  const rewardLedger = "attempt\tmetric\tstatus\tdescription\n";
  return { workflowRun, accessList, decision, trajectory, rewardLedger };
}

export function writeConductorArtifacts(opts) {
  const evidenceDir = path.resolve(opts.evidenceDir);
  return withLock(evidenceDir, () => {
    const artifacts = buildConductorArtifacts(opts);
    writeJsonAtomic(path.join(evidenceDir, "workflow-run.json"), artifacts.workflowRun);
    writeJsonAtomic(path.join(evidenceDir, "access-list.json"), artifacts.accessList);
    writeJsonAtomic(path.join(evidenceDir, "conductor-decision.json"), artifacts.decision);
    writeTextAtomic(path.join(evidenceDir, "trajectory.jsonl"), `${artifacts.trajectory.map((item) => JSON.stringify(item)).join("\n")}\n`);
    writeTextAtomic(path.join(evidenceDir, "reward-ledger.tsv"), artifacts.rewardLedger);
    return {
      command: "orchestrate",
      status: opts.dryRun ? "DRY_RUN" : "PASS",
      dry_run: Boolean(opts.dryRun),
      evidence_dir: evidenceDir,
      artifacts: {
        workflow_run: path.join(evidenceDir, "workflow-run.json"),
        access_list: path.join(evidenceDir, "access-list.json"),
        conductor_decision: path.join(evidenceDir, "conductor-decision.json"),
        trajectory: path.join(evidenceDir, "trajectory.jsonl"),
        reward_ledger: path.join(evidenceDir, "reward-ledger.tsv"),
      },
    };
  });
}

function printReport(report, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${report.status} ${report.command}\n`);
  process.stdout.write(`evidence_dir: ${report.evidence_dir}\n`);
  for (const [name, artifactPath] of Object.entries(report.artifacts || {})) {
    process.stdout.write(`${name}: ${artifactPath}\n`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    printReport(writeConductorArtifacts(opts), opts.json);
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage()}`);
    process.exitCode = 2;
  }
}
