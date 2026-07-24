#!/usr/bin/env node

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);
const checklistTemplate = path.join(workflowDir, "SESSION_CHECKLIST.md");

const STAGES = [
  [1, "orchestrate", "Orchestrate"],
  [2, "recall", "Recall"],
  [3, "research", "Research"],
  [4, "approach", "Approach"],
  [5, "plan", "Plan"],
  [6, "build", "Build"],
  [7, "review", "Review"],
  [8, "deploy", "Deploy / Promote"],
  [9, "memory", "Memory"],
  [10, "knowledge", "Knowledge"],
  [11, "close", "Close"],
];
const STAGE_IDS = new Set(STAGES.map(([, id]) => id));
const STATUS_VALUES = new Set(["pending", "in_progress", "complete", "skipped", "blocked"]);

function usage() {
  return `Usage:
  node workflow/scripts/ff5-session-governance.mjs init \\
    --slice-id <id> --target-repo <dir> --evidence-dir <dir> \\
    [--managed-worktree-id <id> --managed-source-repo <primary-source-repo>] \\
    [--ui-review required|waived --ui-review-reason <reason> --ui-review-approval <reference>] \\
    [--feature-doc required|waived --feature-doc-reason <reason> --feature-doc-approval <reference>] \\
    [--teach required|waived --teach-reason <reason> --teach-approval <reference>] [--json]
  node workflow/scripts/ff5-session-governance.mjs mark \\
    --ledger <file> --stage <stage> --status <status> \\
    [--artifact <path>]... [--note <text>] \\
    [--skip-reason <reason> --user-approval <reference>] [--json]
  node workflow/scripts/ff5-session-governance.mjs worktree-closeout \\
    --ledger <file> --managed-worktree-id <id> --artifact <post-remove-file> \\
    --head <commit-sha> --closed-at <iso-timestamp> [--json]
  node workflow/scripts/ff5-session-governance.mjs check --ledger <file> [--json]
`;
}

function fail(message) {
  throw new Error(message);
}

function parseArgs(argv) {
  const first = argv[0] || "";
  const options = {
    command: ["--help", "-h", "help"].includes(first) ? "" : first,
    help: ["--help", "-h", "help"].includes(first),
    artifacts: [],
    json: false,
  };
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--json") {
      options.json = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (arg === "--artifact") {
      const value = argv[index + 1];
      if (!value) fail("--artifact requires a value");
      options.artifacts.push(value);
      index += 1;
      continue;
    }
    if (!arg.startsWith("--")) fail(`Unexpected argument: ${arg}`);
    const key = arg.slice(2).replace(/-([a-z])/g, (_, char) => char.toUpperCase());
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) fail(`${arg} requires a value`);
    options[key] = value;
    index += 1;
  }
  return options;
}

function resolveDirectory(value, label) {
  if (!value) fail(`${label} is required`);
  const resolved = path.resolve(value);
  if (!fs.existsSync(resolved)) fail(`${label} does not exist: ${resolved}`);
  if (!fs.statSync(resolved).isDirectory()) fail(`${label} is not a directory: ${resolved}`);
  return fs.realpathSync(resolved);
}

function resolveFile(value, label) {
  if (!value) fail(`${label} is required`);
  const resolved = path.resolve(value);
  if (!fs.existsSync(resolved)) fail(`${label} does not exist: ${resolved}`);
  if (!fs.statSync(resolved).isFile()) fail(`${label} is not a file: ${resolved}`);
  return resolved;
}

function now() {
  return new Date().toISOString();
}

function policyItem(options, prefix, defaultMode) {
  const mode = options[prefix] || defaultMode;
  const reason = options[`${prefix}Reason`] || "";
  const approval = options[`${prefix}Approval`] || "";
  if (!options[prefix] && (reason || approval)) {
    fail(`--${prefix.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)} is required when supplying its reason or approval`);
  }
  if (!["required", "waived", "pending"].includes(mode)) {
    fail(`--${prefix.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)} must be required or waived`);
  }
  if (mode === "waived" && (!reason || !approval)) {
    fail(`${prefix} waiver requires both --${prefix.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}-reason and --${prefix.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}-approval`);
  }
  return { mode, reason, user_approval: approval };
}

function managedWorktreeState(id, sourceRepo) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id || "")) fail(`Invalid --managed-worktree-id: ${id || "(empty)"}`);
  if (!sourceRepo) fail("--managed-source-repo is required with --managed-worktree-id");
  return {
    id,
    source_repo: resolveDirectory(sourceRepo, "--managed-source-repo"),
    closed_at: "",
    pushed_head: "",
    closeout_artifact: "",
  };
}

function applyExplicitPolicyOverrides(ledger, options) {
  const policies = [
    ["uiReview", "pending", ledger.artifact_policy.review, "bughunt_ui"],
    ["featureDoc", "required", ledger.artifact_policy.knowledge, "feature_doc"],
    ["teach", "required", ledger.artifact_policy.knowledge, "teach"],
  ];
  for (const [prefix, defaultMode, group, key] of policies) {
    if (options[prefix]) group[key] = policyItem(options, prefix, defaultMode);
    else policyItem(options, prefix, defaultMode);
  }
}

function initialLedger(options) {
  const targetRepo = resolveDirectory(options.targetRepo, "--target-repo");
  if (!options.sliceId) fail("--slice-id is required");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(options.sliceId)) {
    fail(`Invalid --slice-id: ${options.sliceId}`);
  }
  if (!options.evidenceDir) fail("--evidence-dir is required");
  const evidenceDir = path.resolve(options.evidenceDir);
  fs.mkdirSync(evidenceDir, { recursive: true });
  const ledgerPath = path.join(evidenceDir, "session-governance.json");
  const sessionChecklist = path.join(evidenceDir, "session-checklist.md");
  const stageState = Object.fromEntries(STAGES.map(([, id]) => [id, {
    status: "pending",
    artifacts: [],
    notes: [],
    skip_reason: "",
    user_approval: "",
    updated_at: now(),
  }]));
  return {
    schema_version: "1.0.0",
    slice_id: options.sliceId,
    ff5_root: fs.realpathSync(rootDir),
    target_repo: targetRepo,
    target_workspace: targetRepo,
    target_parent: path.dirname(targetRepo),
    evidence_dir: evidenceDir,
    session_checklist: sessionChecklist,
    created_at: now(),
    updated_at: now(),
    artifact_policy: {
      review: {
        code_review: { mode: "required", reason: "", user_approval: "" },
        bughunt_ui: policyItem(options, "uiReview", "pending"),
      },
      memory: { memory_receipt: { mode: "required", reason: "", user_approval: "" } },
      knowledge: {
        feature_doc: policyItem(options, "featureDoc", "required"),
        teach: policyItem(options, "teach", "required"),
      },
      close: { handoff: { mode: "required", reason: "", user_approval: "" } },
    },
    managed_worktree: options.managedWorktreeId ? managedWorktreeState(options.managedWorktreeId, options.managedSourceRepo) : null,
    stages: stageState,
  };
}

function readLedger(ledgerPath) {
  const file = resolveFile(ledgerPath, "--ledger");
  try {
    const ledger = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!ledger?.stages || !ledger?.slice_id || !ledger?.evidence_dir) fail(`Invalid governance ledger: ${file}`);
    return { file, ledger };
  } catch (error) {
    fail(`Could not parse governance ledger ${file}: ${error.message}`);
  }
}

function writeLedger(file, ledger) {
  ledger.updated_at = now();
  fs.writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`);
  writeChecklist(ledger);
}

function modeText(item) {
  if (item.mode === "required") return "required";
  if (item.mode === "pending") return "needs decision";
  return `waived — ${item.user_approval}`;
}

function requiredMarkers(ledger, stageId) {
  if (stageId === "review") {
    const markers = ["code-review"];
    if (ledger.artifact_policy.review.bughunt_ui.mode === "required") markers.push("bughunt-ui");
    return markers;
  }
  if (stageId === "memory") return ["memory-receipt"];
  if (stageId === "knowledge") {
    return [
      ...(ledger.artifact_policy.knowledge.feature_doc.mode === "required" ? ["feature-doc"] : []),
      ...(ledger.artifact_policy.knowledge.teach.mode === "required" ? ["teach"] : []),
    ];
  }
  if (stageId === "close") {
    return ledger.managed_worktree?.id ? ["handoff", "worktree-closeout"] : ["handoff"];
  }
  return [];
}

function priorStageBlockers(ledger, stageId) {
  const index = STAGES.findIndex(([, id]) => id === stageId);
  if (index < 0) return [`Unknown stage: ${stageId}`];
  return STAGES.slice(0, index)
    .filter(([, id]) => !["complete", "skipped"].includes(ledger.stages[id]?.status))
    .map(([, , label]) => `${label} must be complete or approved-skipped first`);
}

function managedCloseoutBlockers(ledger) {
  const managed = ledger.managed_worktree;
  if (!managed?.id) return [];
  const blockers = [];
  if (!managed.source_repo) blockers.push("managed worktree closeout is missing its source repository");
  if (!managed.closed_at) blockers.push("managed worktree closeout is missing closed_at");
  if (!/^[0-9a-f]{40,64}$/i.test(managed.pushed_head || "")) {
    blockers.push("managed worktree closeout is missing a valid pushed_head");
  }
  if (!managed.closeout_artifact) {
    blockers.push("managed worktree closeout is missing its artifact");
  } else {
    const artifact = resolveArtifact(ledger, managed.closeout_artifact);
    if (!fs.existsSync(artifact)) blockers.push(`managed worktree closeout artifact is missing: ${managed.closeout_artifact}`);
    if (!path.basename(artifact).toLowerCase().includes("worktree-closeout")) {
      blockers.push("managed worktree closeout artifact has the wrong filename");
    }
    if (!ledger.stages.close?.artifacts?.includes(managed.closeout_artifact)) {
      blockers.push("managed worktree close stage is not bound to its closeout artifact");
    }
  }
  return blockers;
}

function stagePolicyBlockers(ledger, stageId) {
  if (stageId === "review" && ledger.artifact_policy.review.bughunt_ui.mode === "pending") {
    return ["UI bughunt applicability is undecided"];
  }
  if (stageId === "knowledge") {
    const blockers = [];
    if (ledger.artifact_policy.knowledge.feature_doc.mode === "pending") blockers.push("feature-doc applicability is undecided");
    if (ledger.artifact_policy.knowledge.teach.mode === "pending") blockers.push("Teach applicability is undecided");
    return blockers;
  }
  if (stageId === "close") return managedCloseoutBlockers(ledger);
  return [];
}

function completionBlockers(ledger, stageId, artifacts) {
  const blockers = stagePolicyBlockers(ledger, stageId);
  if (artifacts.length === 0) blockers.push(`${stageId} complete requires at least one --artifact`);
  for (const marker of requiredMarkers(ledger, stageId)) {
    if (!artifacts.some((artifact) => path.basename(artifact).toLowerCase().includes(marker))) {
      blockers.push(`${stageId} is missing required ${marker} evidence`);
    }
  }
  for (const artifact of artifacts) {
    if (!fs.existsSync(resolveArtifact(ledger, artifact))) {
      blockers.push(`${stageId} evidence is missing: ${artifact}`);
    }
  }
  return blockers;
}

function writeChecklist(ledger) {
  const template = fs.readFileSync(checklistTemplate, "utf8");
  const rows = STAGES.map(([number, id, label]) => {
    const stage = ledger.stages[id];
    const required = requiredMarkers(ledger, id).join(", ") || "session evidence";
    const waiver = stage.status === "skipped" ? stage.user_approval : "";
    return `| ${number} | ${label} | ${stage.status} | ${required} | ${waiver || "—"} |`;
  }).join("\n");
  const policy = ledger.artifact_policy;
  const header = [
    "# Session status",
    "",
    `- Slice: \`${ledger.slice_id}\``,
    `- FF5 root: \`${ledger.ff5_root}\``,
    `- Assigned target repo: \`${ledger.target_repo}\``,
    `- Ledger: \`${path.join(ledger.evidence_dir, "session-governance.json")}\``,
    "- This is the session copy. Do not tick boxes in the canonical workflow template.",
    "",
    "| # | Stage | Status | Required evidence | Approved waiver |",
    "|---:|---|---|---|---|",
    rows,
    "",
    "## Conditional artifact decisions",
    "",
    `- UI bughunt: ${modeText(policy.review.bughunt_ui)}`,
    `- Feature doc: ${modeText(policy.knowledge.feature_doc)}`,
    `- Teach: ${modeText(policy.knowledge.teach)}`,
    "",
    "---",
    "",
    "# Canonical workflow checklist",
    "",
    template,
  ].join("\n");
  fs.writeFileSync(ledger.session_checklist, `${header}\n`);
}

function init(options) {
  const candidate = initialLedger(options);
  const ledgerPath = path.join(candidate.evidence_dir, "session-governance.json");
  if (fs.existsSync(ledgerPath)) {
    const { ledger } = readLedger(ledgerPath);
    if (ledger.slice_id !== candidate.slice_id) fail(`Ledger belongs to ${ledger.slice_id}, not ${candidate.slice_id}`);
    if (ledger.target_repo !== candidate.target_repo) fail(`Ledger target mismatch: ${ledger.target_repo} != ${candidate.target_repo}`);
    if (options.managedWorktreeId) {
      if (ledger.managed_worktree?.id && ledger.managed_worktree.id !== options.managedWorktreeId) {
        fail(`Ledger managed worktree mismatch: ${ledger.managed_worktree.id} != ${options.managedWorktreeId}`);
      }
      const requestedManaged = managedWorktreeState(options.managedWorktreeId, options.managedSourceRepo);
      if (ledger.managed_worktree?.source_repo && ledger.managed_worktree.source_repo !== requestedManaged.source_repo) {
        fail(`Ledger managed source mismatch: ${ledger.managed_worktree.source_repo} != ${requestedManaged.source_repo}`);
      }
      if (!ledger.managed_worktree) ledger.managed_worktree = requestedManaged;
    }
    applyExplicitPolicyOverrides(ledger, options);
    writeLedger(ledgerPath, ledger);
    return { status: "RESUMED", ledger_path: ledgerPath, ledger };
  }
  writeLedger(ledgerPath, candidate);
  return { status: "INITIALIZED", ledger_path: ledgerPath, ledger: candidate };
}

function pathWithin(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== "..");
}

function managedStateDirectory(ledger) {
  const testOverride = process.env.NODE_ENV === "test" ? process.env.FF5_MANAGED_WORKTREE_STATE_DIR : "";
  return path.resolve(testOverride || path.join(ledger.ff5_root, ".ff5-state", "managed-worktrees"));
}

function managedRegistryPath(ledger) {
  const sourceRepo = ledger.managed_worktree?.source_repo;
  if (!sourceRepo) fail("managed worktree ledger is missing its source repository");
  const key = crypto.createHash("sha256").update(sourceRepo).digest("hex").slice(0, 16);
  return path.join(managedStateDirectory(ledger), `${key}.json`);
}

function validateManagedRegistryCloseout(ledger, managed, artifact, head, closedAt) {
  const registryPath = managedRegistryPath(ledger);
  if (!fs.existsSync(registryPath)) fail(`managed worktree registry is missing: ${registryPath}`);
  let registry;
  try {
    registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
  } catch (error) {
    fail(`managed worktree registry cannot be read: ${error.message}`);
  }
  if (registry.source_repo !== managed.source_repo || !Array.isArray(registry.records)) {
    fail("managed worktree registry does not match the ledger source repository");
  }
  const record = registry.records.find((item) => item.id === managed.id);
  if (!record) fail(`managed worktree registry has no record for ${managed.id}`);
  if (record.status !== "closed") fail(`managed worktree registry record is not closed: ${managed.id}`);
  if (record.source_repo !== managed.source_repo) fail("managed worktree registry record source does not match the ledger");
  if (record.pushed_head !== head) fail("managed worktree registry pushed head does not match governance closeout");
  if (record.closed_at !== closedAt) fail("managed worktree registry closed timestamp does not match governance closeout");
  if (!record.closeout_artifact || !fs.existsSync(record.closeout_artifact) || fs.realpathSync(record.closeout_artifact) !== artifact) {
    fail("managed worktree registry closeout artifact does not match governance closeout");
  }
  if (fs.existsSync(record.worktree_path)) fail(`managed worktree registry still points to an existing checkout: ${record.worktree_path}`);
  return { registry_path: registryPath, record };
}

function worktreeCloseout(options) {
  const { file, ledger } = readLedger(options.ledger);
  if (!options.managedWorktreeId) fail("--managed-worktree-id is required");
  if (!ledger.managed_worktree?.id || ledger.managed_worktree.id !== options.managedWorktreeId) {
    fail("managed worktree closeout does not match the ledger");
  }
  if (options.artifacts.length !== 1) fail("worktree-closeout requires exactly one --artifact");
  if (!options.head || !/^[0-9a-f]{40,64}$/i.test(options.head)) fail("worktree-closeout requires a full --head commit SHA");
  if (!options.closedAt || Number.isNaN(Date.parse(options.closedAt))) fail("worktree-closeout requires a valid --closed-at timestamp");
  const artifactCandidate = resolveArtifact(ledger, options.artifacts[0]);
  if (!fs.existsSync(artifactCandidate)) fail(`managed worktree closeout artifact is missing: ${options.artifacts[0]}`);
  const artifact = fs.realpathSync(artifactCandidate);
  const evidenceRoot = fs.realpathSync(ledger.evidence_dir);
  if (!pathWithin(evidenceRoot, artifact)) fail("managed worktree closeout artifact must be inside the ledger evidence directory");
  if (!path.basename(artifact).toLowerCase().includes("worktree-closeout")) {
    fail("managed worktree closeout artifact must include worktree-closeout in its filename");
  }
  validateManagedRegistryCloseout(ledger, ledger.managed_worktree, artifact, options.head, options.closedAt);
  ledger.managed_worktree.closed_at = options.closedAt;
  ledger.managed_worktree.pushed_head = options.head;
  ledger.managed_worktree.closeout_artifact = artifact;
  if (!ledger.stages.close.artifacts.includes(artifact)) ledger.stages.close.artifacts.push(artifact);
  ledger.stages.close.updated_at = now();
  writeLedger(file, ledger);
  return { status: "UPDATED", ledger_path: file, ledger };
}

function managedRegistryProofBlockers(ledger) {
  const managed = ledger.managed_worktree;
  if (!managed?.id || !managed.closed_at || !managed.pushed_head || !managed.closeout_artifact) return [];
  try {
    validateManagedRegistryCloseout(
      ledger,
      managed,
      fs.realpathSync(resolveArtifact(ledger, managed.closeout_artifact)),
      managed.pushed_head,
      managed.closed_at,
    );
    return [];
  } catch (error) {
    return [`managed worktree registry closeout proof failed: ${error.message}`];
  }
}

function mark(options) {
  const { file, ledger } = readLedger(options.ledger);
  if (!STAGE_IDS.has(options.stage)) fail(`Unknown --stage: ${options.stage}`);
  if (!STATUS_VALUES.has(options.status)) fail(`Unknown --status: ${options.status}`);
  const stage = ledger.stages[options.stage];
  const artifacts = options.artifacts || [];
  if (options.status !== "pending") {
    const blockers = priorStageBlockers(ledger, options.stage);
    if (blockers.length) fail(`${options.stage} cannot advance: ${blockers.join("; ")}`);
  }
  const allArtifacts = [...stage.artifacts, ...artifacts];
  if (options.status === "complete") {
    const blockers = completionBlockers(ledger, options.stage, allArtifacts);
    if (blockers.length) fail(`${options.stage} cannot complete: ${blockers.join("; ")}`);
  }
  if (options.status === "skipped") {
    if (!options.skipReason) fail(`${options.stage} skipped requires --skip-reason`);
    if (!options.userApproval) fail(`${options.stage} skipped requires --user-approval`);
    if (allArtifacts.length === 0) fail(`${options.stage} skipped requires a waiver --artifact`);
    for (const artifact of allArtifacts) {
      if (!fs.existsSync(resolveArtifact(ledger, artifact))) {
        fail(`${options.stage} waiver evidence is missing: ${artifact}`);
      }
    }
  }
  stage.status = options.status;
  for (const artifact of artifacts) {
    if (!stage.artifacts.includes(artifact)) stage.artifacts.push(artifact);
  }
  if (options.note) stage.notes.push(options.note);
  if (options.skipReason) stage.skip_reason = options.skipReason;
  if (options.userApproval) stage.user_approval = options.userApproval;
  stage.updated_at = now();
  writeLedger(file, ledger);
  return { status: "UPDATED", ledger_path: file, ledger };
}

function resolveArtifact(ledger, artifact) {
  if (path.isAbsolute(artifact)) return artifact;
  const rootCandidate = path.resolve(ledger.ff5_root, artifact);
  if (fs.existsSync(rootCandidate)) return rootCandidate;
  return path.resolve(ledger.evidence_dir, artifact);
}

function policyBlockers(ledger) {
  const blockers = [];
  const policies = [
    ["UI bughunt", ledger.artifact_policy.review.bughunt_ui],
    ["feature-doc", ledger.artifact_policy.knowledge.feature_doc],
    ["Teach", ledger.artifact_policy.knowledge.teach],
  ];
  for (const [label, item] of policies) {
    if (item.mode === "pending") blockers.push(`${label} applicability is undecided`);
    if (item.mode === "waived" && (!item.reason || !item.user_approval)) {
      blockers.push(`${label} waiver is missing a reason or user approval`);
    }
  }
  return blockers;
}

// Marker-name matching alone is gameable: any file named to contain the
// keyword passes. For artifact types backed by a JSON schema, run the real
// validator on the containing directory so content must actually conform.
const SCHEMA_BACKED_TYPES = [
  "browser-validation",
  "warning-ledger",
  "python-node-seam-proof",
  "gate-completion",
  "handoff-resume",
];

function schemaValidationBlockers(ledger) {
  const byDir = new Map();
  for (const [, id] of STAGES) {
    const stage = ledger.stages[id];
    if (!stage) continue;
    for (const artifact of stage.artifacts) {
      const filePath = resolveArtifact(ledger, artifact);
      if (!filePath.toLowerCase().endsWith(".json") || !fs.existsSync(filePath)) continue;
      const base = path.basename(filePath).toLowerCase();
      const type = SCHEMA_BACKED_TYPES.find((t) => base.includes(t));
      if (!type) continue;
      const dir = path.dirname(filePath);
      if (!byDir.has(dir)) byDir.set(dir, new Set());
      byDir.get(dir).add(type);
    }
  }
  const blockers = [];
  for (const [dir, types] of byDir) {
    const requireList = [...types].join(",");
    const result = spawnSync(
      process.execPath,
      [path.join(scriptDir, "validate-evidence-artifacts.mjs"), dir, "--require", requireList],
      { encoding: "utf8" },
    );
    if (result.status !== 0) {
      const detail = `${result.stdout ?? ""}${result.stderr ?? ""}`
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 5)
        .join(" | ");
      blockers.push(`schema validation FAILED for ${dir} (--require ${requireList}): ${detail}`);
    }
  }
  return blockers;
}

function check(options) {
  const { file, ledger } = readLedger(options.ledger);
  const blockers = [
    ...policyBlockers(ledger),
    ...managedRegistryProofBlockers(ledger),
    ...schemaValidationBlockers(ledger),
  ];
  const managedClosed = Boolean(
    ledger.managed_worktree?.closed_at
    && ledger.managed_worktree?.pushed_head
    && ledger.managed_worktree?.closeout_artifact,
  );
  if (!fs.existsSync(ledger.target_repo) && !managedClosed) {
    blockers.push(`assigned target repo is missing: ${ledger.target_repo}`);
  }
  for (const [, id, label] of STAGES) {
    const stage = ledger.stages[id];
    if (!stage) {
      blockers.push(`${label} stage is missing`);
      continue;
    }
    if (stage.status === "complete") {
      if (stage.artifacts.length === 0) blockers.push(`${label} is complete without evidence`);
      if (id === "close") blockers.push(...managedCloseoutBlockers(ledger));
      const markers = requiredMarkers(ledger, id);
      for (const marker of markers) {
        if (!stage.artifacts.some((artifact) => path.basename(artifact).toLowerCase().includes(marker))) {
          blockers.push(`${label} is missing required ${marker} evidence`);
        }
      }
    } else if (stage.status === "skipped") {
      if (!stage.skip_reason || !stage.user_approval) blockers.push(`${label} waiver is missing a reason or user approval`);
      if (stage.artifacts.length === 0) blockers.push(`${label} waiver is missing evidence`);
    } else {
      blockers.push(`${label} is ${stage.status}`);
    }
    for (const artifact of stage.artifacts) {
      const filePath = resolveArtifact(ledger, artifact);
      if (!fs.existsSync(filePath)) blockers.push(`${label} evidence is missing: ${artifact}`);
    }
  }
  const report = {
    command: "ff5-session-governance check",
    status: blockers.length === 0 ? "PASS" : "FAIL",
    ledger_path: file,
    slice_id: ledger.slice_id,
    target_repo: ledger.target_repo,
    blockers,
  };
  return report;
}

function print(value, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${value.status} ${value.command || "ff5-session-governance"}\n`);
  if (value.blockers?.length) {
    for (const blocker of value.blockers) process.stdout.write(`- BLOCKER ${blocker}\n`);
  } else if (value.ledger_path) {
    process.stdout.write(`- ledger: ${value.ledger_path}\n`);
  }
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
    if (options.help || !options.command) {
      process.stdout.write(usage());
      return;
    }
    if (options.command === "init") {
      print(init(options), options.json);
      return;
    }
    if (options.command === "mark") {
      print(mark(options), options.json);
      return;
    }
    if (options.command === "worktree-closeout") {
      print(worktreeCloseout(options), options.json);
      return;
    }
    if (options.command === "check") {
      const report = check(options);
      print(report, options.json);
      if (report.status !== "PASS") process.exitCode = 1;
      return;
    }
    fail(`Unknown command: ${options.command}`);
  } catch (error) {
    const report = { status: "FAIL", error: error.message };
    if (options?.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else process.stderr.write(`ff5-session-governance: ${error.message}\n`);
    process.exitCode = 64;
  }
}

main();
