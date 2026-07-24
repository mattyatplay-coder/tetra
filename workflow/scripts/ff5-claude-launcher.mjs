#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);
const governanceScript = path.join(scriptDir, "ff5-session-governance.mjs");
const managedWorktreesScript = path.join(scriptDir, "ff5-managed-worktrees.mjs");
const commandTimeoutMs = 30_000;

function usage() {
  return `Usage:
  ./ff5 claude --target-repo <source-repo> [--slice-id <new-slice-id> | --resume <slice-id>] --evidence-dir <dir> \\
    [--start-new --user-decision <user-reference>] \\
    [--ui-review required|waived --ui-review-reason <reason> --ui-review-approval <reference>] \\
    [--feature-doc required|waived --feature-doc-reason <reason> --feature-doc-approval <reference>] \\
    [--teach required|waived --teach-reason <reason> --teach-approval <reference>] \\
    [--dry-run] [--json] [-- <Claude Code arguments>]
`;
}

function fail(message) {
  throw new Error(message);
}

function parseArgs(argv) {
  const options = { claudeArgs: [], json: false, dryRun: false, startNew: false };
  let passthrough = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (passthrough) {
      options.claudeArgs.push(arg);
      continue;
    }
    if (arg === "--") {
      passthrough = true;
      continue;
    }
    if (arg === "--json") {
      options.json = true;
      continue;
    }
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (arg === "--start-new") {
      options.startNew = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      options.help = true;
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

function resolveSource(value) {
  if (!value) fail("--target-repo is required");
  const resolved = path.resolve(value);
  if (!fs.existsSync(resolved)) fail(`Source repo does not exist: ${resolved}`);
  if (!fs.statSync(resolved).isDirectory()) fail(`Source repo is not a directory: ${resolved}`);
  return fs.realpathSync(resolved);
}

function requireEvidenceDir(options) {
  if (!options.evidenceDir) fail("--evidence-dir is required");
  return path.resolve(options.evidenceDir);
}

function sessionSliceId(options) {
  if (options.resume && options.startNew) fail("--resume and --start-new cannot be used together");
  if (options.resume && options.sliceId && options.resume !== options.sliceId) {
    fail("--slice-id must match --resume when both are supplied");
  }
  const sliceId = options.resume || options.sliceId;
  if (!sliceId) fail("--slice-id is required when not resuming a managed worktree");
  return sliceId;
}

function invokeJson(script, args, label) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    timeout: commandTimeoutMs,
    killSignal: "SIGTERM",
  });
  if (result.error) fail(`${label} could not complete: ${result.error.message}`);
  let payload;
  try {
    payload = JSON.parse(result.stdout || "{}");
  } catch (error) {
    fail(`${label} returned invalid JSON: ${error.message}`);
  }
  if (result.status !== 0) fail(`${label}: ${payload.error || result.stderr || result.stdout}`.trim());
  return payload;
}

function invokeManagedWorktrees(args) {
  return invokeJson(managedWorktreesScript, args, "Managed worktree operation failed");
}

function invokeGovernance(options, sourceRepo, targetRepo, managedWorktreeId, evidenceDir) {
  const args = [
    "init",
    "--slice-id", managedWorktreeId,
    "--managed-worktree-id", managedWorktreeId,
    "--managed-source-repo", sourceRepo,
    "--target-repo", targetRepo,
    "--evidence-dir", evidenceDir,
    "--json",
  ];
  const policyFlags = [
    ["uiReview", "ui-review"],
    ["uiReviewReason", "ui-review-reason"],
    ["uiReviewApproval", "ui-review-approval"],
    ["featureDoc", "feature-doc"],
    ["featureDocReason", "feature-doc-reason"],
    ["featureDocApproval", "feature-doc-approval"],
    ["teach", "teach"],
    ["teachReason", "teach-reason"],
    ["teachApproval", "teach-approval"],
  ];
  for (const [key, flag] of policyFlags) {
    if (options[key]) args.push(`--${flag}`, options[key]);
  }
  return invokeJson(governanceScript, args, "Could not initialize governance ledger");
}

function formatUncompletedTasks(tasks) {
  return tasks.map((task) => `${task.slice_id} (${task.status}) at ${task.worktree_path}`).join("; ");
}

function requireUserDecision(options, intake) {
  if (options.resume && !options.userDecision) fail("--user-decision is required when resuming unfinished work");
  if (options.startNew && !options.userDecision) fail("--start-new requires --user-decision");
  if (intake.uncompleted_tasks.length && !options.resume && !options.startNew) {
    fail(`UNFINISHED_PROJECT_DECISION_REQUIRED: ${formatUncompletedTasks(intake.uncompleted_tasks)}. Ask the user to resume one or start a new task with --start-new --user-decision.`);
  }
}

function canonicalPath(value) {
  const resolved = path.resolve(value);
  let existingAncestor = resolved;
  const suffix = [];
  while (!fs.existsSync(existingAncestor)) {
    const parent = path.dirname(existingAncestor);
    if (parent === existingAncestor) return resolved;
    suffix.unshift(path.basename(existingAncestor));
    existingAncestor = parent;
  }
  return path.join(fs.realpathSync(existingAncestor), ...suffix);
}

function resumeTaskFromIntake(intake, sliceId) {
  const task = intake.uncompleted_tasks.find((item) => item.slice_id === sliceId);
  if (!task) fail(`No unfinished managed worktree exists for --resume ${sliceId}`);
  if (!task.exists) fail(`Managed worktree for --resume ${sliceId} is missing: ${task.worktree_path}`);
  return task;
}

function requireRecordedEvidenceDir(task, evidenceDir) {
  if (canonicalPath(task.evidence_dir) !== canonicalPath(evidenceDir)) {
    fail(`--evidence-dir must match the recorded managed-worktree evidence directory for ${task.slice_id}: ${task.evidence_dir}`);
  }
}

function plannedResume(intake, sliceId) {
  const task = resumeTaskFromIntake(intake, sliceId);
  return {
    command: "ff5-managed-worktrees resume",
    status: "DRY_RUN",
    source_repo: intake.source_repo,
    worktree_path: task.worktree_path,
    worktree: { path: task.worktree_path, branch: task.branch },
    record: { id: task.slice_id, branch: task.branch, status: task.status },
    registry_path: intake.registry_path,
  };
}

function reportFor(options, sourceRepo, managed, governance, intake, evidenceDir) {
  const targetRepo = managed.worktree.path;
  const sourceParent = path.dirname(sourceRepo);
  const env = {
    FF5_ROOT: fs.realpathSync(rootDir),
    FF5_TARGET_REPO: targetRepo,
    FF5_SOURCE_REPO: sourceRepo,
    FF5_MANAGED_WORKTREE_ID: managed.record.id,
    FF5_SLICE_ID: managed.record.id,
    FF5_EVIDENCE_DIR: evidenceDir,
    FF5_STAGE_ROUTING: path.join(rootDir, "configs", "routes", "stage-routing.json"),
    FF5_GOVERNANCE_LEDGER: governance.ledger_path,
    FF5_GOVERNANCE_ENFORCE: "1",
    AGENTOS_WORKSPACE: targetRepo,
    AGENTOS_VAULT: path.join(sourceParent, "agentos-vault"),
    CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: "1",
  };
  return {
    status: options.dryRun ? "DRY_RUN" : "READY",
    ff5_root: env.FF5_ROOT,
    source_repo: sourceRepo,
    source_parent: sourceParent,
    target_repo: targetRepo,
    target_workspace: targetRepo,
    target_parent: path.dirname(targetRepo),
    target_claude_loading: true,
    managed_worktree: managed.record,
    uncompleted_tasks: intake.uncompleted_tasks,
    governance_ledger: governance.ledger_path,
    session_checklist: governance.ledger.session_checklist,
    evidence_dir: evidenceDir,
    command: process.env.NODE_ENV === "test" && process.env.FF5_CLAUDE_COMMAND ? process.env.FF5_CLAUDE_COMMAND : "claude",
    args: ["--add-dir", targetRepo, ...options.claudeArgs],
    env,
  };
}

function plannedGovernance(evidenceDir, sliceId) {
  return {
    ledger_path: path.join(evidenceDir, "session-governance.json"),
    ledger: { session_checklist: path.join(evidenceDir, "session-checklist.md"), slice_id: sliceId },
  };
}

function print(report, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${report.status} ff5 claude\n`);
  process.stdout.write(`- Source repo: ${report.source_repo}\n`);
  process.stdout.write(`- Managed target repo: ${report.target_repo}\n`);
  process.stdout.write(`- Governance ledger: ${report.governance_ledger}\n`);
  process.stdout.write(`- Command: ${report.command} ${report.args.join(" ")}\n`);
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
    if (options.help) {
      process.stdout.write(usage());
      return;
    }
    const sourceRepo = resolveSource(options.targetRepo);
    const evidenceDir = requireEvidenceDir(options);
    const sliceId = sessionSliceId(options);
    const intake = invokeManagedWorktrees(["intake", "--target-repo", sourceRepo, "--json"]);
    requireUserDecision(options, intake);
    if (options.resume) requireRecordedEvidenceDir(resumeTaskFromIntake(intake, sliceId), evidenceDir);

    let managed;
    if (options.dryRun) {
      managed = options.resume
        ? plannedResume(intake, sliceId)
        : invokeManagedWorktrees([
          "create", "--target-repo", sourceRepo, "--slice-id", sliceId,
          "--evidence-dir", evidenceDir, "--dry-run", "--json",
        ]);
      print(reportFor(options, sourceRepo, managed, plannedGovernance(evidenceDir, sliceId), intake, evidenceDir), options.json);
      return;
    }

    managed = options.resume
      ? invokeManagedWorktrees([
        "resume", "--target-repo", sourceRepo, "--slice-id", sliceId,
        "--user-decision", options.userDecision, "--json",
      ])
      : invokeManagedWorktrees([
        "create", "--target-repo", sourceRepo, "--slice-id", sliceId,
        "--evidence-dir", evidenceDir,
        "--user-decision", options.userDecision || "No unfinished task was present at session entry.",
        "--json",
      ]);
    let governance;
    try {
      governance = invokeGovernance(options, sourceRepo, managed.worktree.path, managed.record.id, evidenceDir);
      invokeManagedWorktrees([
        "bind", "--target-repo", sourceRepo, "--slice-id", managed.record.id,
        "--ledger", governance.ledger_path, "--json",
      ]);
    } catch (error) {
      let recovery = "";
      if (managed.record.status === "active") {
        recovery = ` Existing managed worktree ${managed.record.id} remains active; inspect it with ./ff5 worktrees intake --target-repo ${sourceRepo} --json.`;
      } else {
        try {
          invokeManagedWorktrees([
            "bootstrap-failed", "--target-repo", sourceRepo, "--slice-id", managed.record.id,
            "--reason", error.message, "--json",
          ]);
          recovery = ` Managed worktree ${managed.record.id} is retained as bootstrap_failed; inspect it with ./ff5 worktrees intake --target-repo ${sourceRepo} --json.`;
        } catch (recoveryError) {
          recovery = ` Managed worktree ${managed.record.id} may need manual recovery because bootstrap status could not be recorded: ${recoveryError.message}`;
        }
      }
      fail(`${error.message}.${recovery}`);
    }
    const report = reportFor(options, sourceRepo, managed, governance, intake, evidenceDir);
    if (options.json) print(report, true);
    const result = spawnSync(report.command, report.args, {
      cwd: report.ff5_root,
      env: { ...process.env, ...report.env },
      stdio: "inherit",
    });
    process.exitCode = result.status ?? 1;
  } catch (error) {
    const report = { status: "FAIL", error: error.message };
    if (options?.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    else process.stderr.write(`ff5 claude: ${error.message}\n`);
    process.exitCode = 64;
  }
}

main();
