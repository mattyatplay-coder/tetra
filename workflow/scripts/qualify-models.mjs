#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);

function usage() {
  return `Usage:
  node workflow/scripts/qualify-models.mjs --evidence-dir <dir> [--evidence-dir <dir> ...] [--evidence-root <dir> ...] [--min-runs <n>] [--json]

Aggregates completed FF5 model lane scorecards into task-permission evidence.
Each scorecard is revalidated with validate-lane-result before it can count as a pass.
`;
}

function parseArgs(argv) {
  const opts = {
    evidenceDirs: [],
    evidenceRoots: [],
    minRuns: 3,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--evidence-dir") {
      i += 1;
      if (!argv[i]) throw new Error("--evidence-dir requires a value");
      opts.evidenceDirs.push(path.resolve(argv[i]));
    } else if (arg.startsWith("--evidence-dir=")) {
      opts.evidenceDirs.push(path.resolve(arg.slice("--evidence-dir=".length)));
    } else if (arg === "--evidence-root") {
      i += 1;
      if (!argv[i]) throw new Error("--evidence-root requires a value");
      opts.evidenceRoots.push(path.resolve(argv[i]));
    } else if (arg.startsWith("--evidence-root=")) {
      opts.evidenceRoots.push(path.resolve(arg.slice("--evidence-root=".length)));
    } else if (arg === "--min-runs") {
      i += 1;
      opts.minRuns = parsePositiveInteger(argv[i], "--min-runs");
    } else if (arg.startsWith("--min-runs=")) {
      opts.minRuns = parsePositiveInteger(arg.slice("--min-runs=".length), "--min-runs");
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      opts.evidenceDirs.push(path.resolve(arg));
    }
  }

  if (!opts.help && opts.evidenceDirs.length === 0 && opts.evidenceRoots.length === 0) {
    throw new Error("At least one --evidence-dir or --evidence-root is required.");
  }
  return opts;
}

function parsePositiveInteger(value, label) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${label} must be a positive integer`);
  }
  return parsed;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function loadConfigs() {
  return {
    lanes: readJson(path.join(rootDir, "harness/lanes/golden-task-lanes.json")),
    models: readJson(path.join(rootDir, "configs/models/models.json")),
    routes: readJson(path.join(rootDir, "configs/routes/routes.json")),
  };
}

function collectEvidenceDirs(opts) {
  const dirs = new Set();
  for (const dir of opts.evidenceDirs) {
    dirs.add(dir);
  }
  for (const root of opts.evidenceRoots) {
    for (const scorecard of findScorecards(root)) {
      dirs.add(path.dirname(scorecard));
    }
  }
  return [...dirs].sort();
}

function findScorecards(root) {
  const found = [];
  if (!fs.existsSync(root)) {
    return found;
  }
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (![".git", "node_modules"].includes(entry.name)) {
          stack.push(fullPath);
        }
      } else if (entry.isFile() && entry.name === "model-scorecard.json") {
        found.push(fullPath);
      }
    }
  }
  return found.sort();
}

function inspectEvidenceDir(dir) {
  const scorecardPath = path.join(dir, "model-scorecard.json");
  if (!fs.existsSync(scorecardPath)) {
    return {
      evidence_dir: dir,
      status: "MISSING",
      scorecard_path: scorecardPath,
      errors: [`Missing scorecard: ${scorecardPath}`],
    };
  }
  let scorecard = null;
  try {
    scorecard = readJson(scorecardPath);
  } catch (error) {
    return {
      evidence_dir: dir,
      status: "INVALID",
      scorecard_path: scorecardPath,
      errors: [error.message],
    };
  }

  const validation = validateLaneResult({
    evidenceDir: dir,
    laneId: scorecard.lane_id,
    modelId: scorecard.model_id,
  });
  const metrics = scorecard.metrics || {};
  const guardrailViolations = {
    invented_paths: metrics.invented_paths || 0,
    ignored_instructions: metrics.ignored_instructions || 0,
    invalid_edits: metrics.invalid_edits || 0,
  };
  const hasGuardrailViolation = Object.values(guardrailViolations).some((value) => value > 0);
  const qualificationScope = scorecard.qualification_scope || "model_run";
  const validPass = validation.status === "PASS" && scorecard.status === "PASS" && !hasGuardrailViolation;
  const runStatus = !validPass
    ? "FAIL"
    : qualificationScope === "model_run"
      ? "PASS"
      : qualificationScope === "harness_fixture"
        ? "FIXTURE"
        : "PROOF";

  return {
    evidence_dir: dir,
    status: runStatus,
    qualification_scope: qualificationScope,
    scorecard_path: scorecardPath,
    lane_id: scorecard.lane_id || null,
    model_id: scorecard.model_id || null,
    score: Number.isInteger(scorecard.score) ? scorecard.score : null,
    scorecard_status: scorecard.status || null,
    metrics: {
      task_success: metrics.task_success === true,
      test_status: metrics.test_status || null,
      evidence_status: metrics.evidence_status || null,
      repair_loops: Number.isInteger(metrics.repair_loops) ? metrics.repair_loops : null,
      token_input: Number.isInteger(metrics.token_input) ? metrics.token_input : null,
      token_output: Number.isInteger(metrics.token_output) ? metrics.token_output : null,
      elapsed_ms: Number.isInteger(metrics.elapsed_ms) ? metrics.elapsed_ms : null,
      teach_artifact_status: metrics.teach_artifact_status || null,
      ...guardrailViolations,
    },
    validation,
    guardrail_violations: guardrailViolations,
    errors: [
      ...(validation.errors || []),
      ...(hasGuardrailViolation ? [`guardrail violation: ${JSON.stringify(guardrailViolations)}`] : []),
    ],
  };
}

function validateLaneResult({ evidenceDir, laneId, modelId }) {
  if (!laneId || !modelId) {
    return {
      status: "FAIL",
      errors: ["scorecard missing lane_id or model_id"],
    };
  }
  const result = spawnSync(process.execPath, [
    "workflow/scripts/validate-lane-result.mjs",
    evidenceDir,
    "--lane",
    laneId,
    "--model",
    modelId,
    "--json",
  ], {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  try {
    const parsed = JSON.parse(result.stdout || "{}");
    return {
      status: result.status === 0 ? "PASS" : "FAIL",
      exit_code: result.status,
      errors: parsed.errors || [],
      warnings: parsed.warnings || [],
      score: parsed.score ?? null,
    };
  } catch (error) {
    return {
      status: "FAIL",
      exit_code: result.status,
      errors: [error.message, result.stderr || result.stdout || "validate-lane-result produced no output"],
    };
  }
}

function aggregateRuns({ runs, configs, minRuns }) {
  const groups = new Map();
  for (const run of runs) {
    if (!run.model_id || !run.lane_id) {
      continue;
    }
    const key = `${run.model_id}\0${run.lane_id}`;
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(run);
  }

  const rows = [];
  for (const [key, groupRuns] of groups.entries()) {
    const [modelId, laneId] = key.split("\0");
    const model = (configs.models.models || []).find((item) => item.id === modelId) || null;
    const lane = (configs.lanes.lanes || []).find((item) => item.id === laneId) || null;
    const taskClass = lane?.task_class || null;
    const routeAllowed = Boolean((configs.routes.routes || []).find((route) => route.task_class === taskClass && route.model === modelId));
    const modelDeclaredAllowed = Boolean(model?.allowed_task_classes?.includes(taskClass));
    const fixtureRuns = groupRuns.filter((run) => run.qualification_scope === "harness_fixture");
    const proofOnlyRuns = groupRuns.filter((run) => run.qualification_scope === "proof_only");
    const nonModelProofRuns = groupRuns.filter((run) => run.qualification_scope !== "model_run");
    const modelRuns = groupRuns.filter((run) => run.qualification_scope === "model_run");
    const passRuns = modelRuns.filter((run) => run.status === "PASS");
    const guardrailViolationRuns = groupRuns.filter((run) => Object.values(run.guardrail_violations || {}).some((value) => value > 0));
    const validScores = passRuns.map((run) => run.score).filter(Number.isInteger);
    const averageScore = validScores.length
      ? Math.round(validScores.reduce((sum, score) => sum + score, 0) / validScores.length)
      : 0;
    const threshold = lane?.promotion_threshold ?? 100;
    const passRate = modelRuns.length ? passRuns.length / modelRuns.length : 0;
    const totalRepairLoops = groupRuns.reduce((sum, run) => sum + (run.metrics?.repair_loops || 0), 0);
    const tokenInput = sumNullable(groupRuns.map((run) => run.metrics?.token_input));
    const tokenOutput = sumNullable(groupRuns.map((run) => run.metrics?.token_output));
    const elapsedMs = sumNullable(groupRuns.map((run) => run.metrics?.elapsed_ms));
    const teachPassCount = groupRuns.filter((run) => run.metrics?.teach_artifact_status === "PASS").length;

    let classification = "needs_more_runs";
    let permissionEffect = "supervisor_required";
    let reason = `Only ${passRuns.length}/${minRuns} required passing model run(s) are available.`;

    if (guardrailViolationRuns.length) {
      classification = "demoted";
      permissionEffect = "demote";
      reason = "At least one run recorded invented paths, ignored instructions, or invalid edits.";
    } else if (nonModelProofRuns.length && passRuns.length === 0) {
      classification = "needs_more_runs";
      permissionEffect = "supervisor_required";
      reason = `${nonModelProofRuns.length} non-model proof run(s) validated, but only model_run scorecards can grant model permissions.`;
    } else if (passRuns.length >= minRuns && passRate === 1 && averageScore >= threshold) {
      classification = "qualified";
      permissionEffect = routeAllowed || modelDeclaredAllowed ? "keep_current" : "promote";
      reason = `All ${passRuns.length} run(s) passed and average score ${averageScore} meets threshold ${threshold}.`;
    } else if (passRuns.length >= minRuns && averageScore < threshold) {
      classification = "not_qualified";
      permissionEffect = "supervisor_required";
      reason = `Average score ${averageScore} is below threshold ${threshold}.`;
    } else if (groupRuns.some((run) => run.status === "FAIL")) {
      classification = "not_qualified";
      permissionEffect = "supervisor_required";
      reason = `${groupRuns.filter((run) => run.status === "FAIL").length} run(s) failed validation.`;
    }

    rows.push({
      model_id: modelId,
      model_label: model?.label || null,
      lane_id: laneId,
      task_class: taskClass,
      runs: groupRuns.length,
      model_run_count: modelRuns.length,
      pass_count: passRuns.length,
      fixture_count: fixtureRuns.length,
      proof_only_count: proofOnlyRuns.length,
      pass_rate: Number(passRate.toFixed(4)),
      average_score: averageScore,
      required_score: threshold,
      min_runs_required: minRuns,
      route_allowed_currently: routeAllowed,
      model_declared_allowed: modelDeclaredAllowed,
      guardrail_violations: {
        invented_paths: sumNumbers(groupRuns.map((run) => run.metrics?.invented_paths)),
        ignored_instructions: sumNumbers(groupRuns.map((run) => run.metrics?.ignored_instructions)),
        invalid_edits: sumNumbers(groupRuns.map((run) => run.metrics?.invalid_edits)),
      },
      repair_loops: totalRepairLoops,
      token_input: tokenInput,
      token_output: tokenOutput,
      elapsed_ms: elapsedMs,
      teach_artifact_pass_count: teachPassCount,
      classification,
      permission_effect: permissionEffect,
      reason,
      evidence_dirs: groupRuns.map((run) => run.evidence_dir).sort(),
    });
  }

  return rows.sort((left, right) => `${left.model_id}/${left.lane_id}`.localeCompare(`${right.model_id}/${right.lane_id}`));
}

function sumNumbers(values) {
  return values.reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
}

function sumNullable(values) {
  const numeric = values.filter(Number.isInteger);
  return numeric.length ? numeric.reduce((sum, value) => sum + value, 0) : null;
}

function buildPermissionDecisions(rows) {
  return rows.map((row) => {
    const action = permissionAction(row.permission_effect);
    return {
      model_id: row.model_id,
      lane_id: row.lane_id,
      task_class: row.task_class,
      classification: row.classification,
      permission_effect: row.permission_effect,
      action,
      route_allowed_currently: row.route_allowed_currently,
      model_declared_allowed: row.model_declared_allowed,
      promotion_threshold_met: row.average_score >= row.required_score,
      minimum_runs_met: row.pass_count >= row.min_runs_required,
      pass_rate: row.pass_rate,
      average_score: row.average_score,
      required_score: row.required_score,
      guardrail_violations: row.guardrail_violations,
      repair_loops: row.repair_loops,
      token_input: row.token_input,
      token_output: row.token_output,
      elapsed_ms: row.elapsed_ms,
      teach_artifact_pass_count: row.teach_artifact_pass_count,
      evidence_dirs: row.evidence_dirs,
      reason: row.reason,
    };
  });
}

function permissionAction(permissionEffect) {
  if (permissionEffect === "promote") {
    return "add_route_candidate_after_review";
  }
  if (permissionEffect === "keep_current") {
    return "keep_existing_permission";
  }
  if (permissionEffect === "demote") {
    return "remove_or_disable_route_until_supervisor_review";
  }
  return "do_not_grant_permission";
}

function summarizePermissionDecisions(decisions) {
  return {
    promote: decisions.filter((item) => item.permission_effect === "promote").length,
    keep_current: decisions.filter((item) => item.permission_effect === "keep_current").length,
    demote: decisions.filter((item) => item.permission_effect === "demote").length,
    supervisor_required: decisions.filter((item) => item.permission_effect === "supervisor_required").length,
  };
}

function buildReport(opts) {
  const configs = loadConfigs();
  const evidenceDirs = collectEvidenceDirs(opts);
  const runs = evidenceDirs.map(inspectEvidenceDir);
  const rows = aggregateRuns({ runs, configs, minRuns: opts.minRuns });
  const permissionDecisions = buildPermissionDecisions(rows);
  const hasDemotion = rows.some((row) => row.permission_effect === "demote");
  const hasQualified = rows.some((row) => row.classification === "qualified");
  const status = hasDemotion ? "FAIL" : hasQualified ? "PASS" : "PARTIAL";
  return {
    command: "qualify-models",
    status,
    min_runs_required: opts.minRuns,
    evidence_dirs: evidenceDirs,
    run_count: runs.length,
    valid_run_count: runs.filter((run) => run.status === "PASS").length,
    non_model_proof_count: runs.filter((run) => run.status === "FIXTURE" || run.status === "PROOF").length,
    permission_summary: summarizePermissionDecisions(permissionDecisions),
    permission_decisions: permissionDecisions,
    rows,
    runs,
  };
}

function printReport(report, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${report.status} qualify-models\n`);
  process.stdout.write(`model_valid_runs: ${report.valid_run_count}/${report.run_count}\n`);
  process.stdout.write(`non_model_proof_runs: ${report.non_model_proof_count}\n`);
  process.stdout.write(`min_runs_required: ${report.min_runs_required}\n`);
  process.stdout.write(`permission_summary: promote=${report.permission_summary.promote} keep_current=${report.permission_summary.keep_current} demote=${report.permission_summary.demote} supervisor_required=${report.permission_summary.supervisor_required}\n`);
  for (const row of report.rows) {
    process.stdout.write(`- ${row.model_id}/${row.lane_id}: ${row.classification} score=${row.average_score}/${row.required_score} passes=${row.pass_count}/${row.model_run_count} fixtures=${row.fixture_count} proof_only=${row.proof_only_count} permission=${row.permission_effect}\n`);
    process.stdout.write(`  reason: ${row.reason}\n`);
  }
}

function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(usage());
      return;
    }
    const report = buildReport(opts);
    printReport(report, opts.json);
    if (report.status === "FAIL") {
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage()}`);
    process.exitCode = 2;
  }
}

main();
