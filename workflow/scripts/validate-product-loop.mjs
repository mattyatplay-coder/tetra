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
  node workflow/scripts/validate-product-loop.mjs <evidence-dir> --target-repo <repo> [--json]

Validates full FF5 product-loop proof:
- task packet artifact;
- plan artifact;
- lane result and schema-backed evidence validation;
- passing code-review artifact;
- browser proof artifact;
- Teach artifact;
- reusable skill candidate artifact;
- clean committed target repo.
`;
}

function parseArgs(argv) {
  const opts = {
    evidenceDir: null,
    targetRepo: null,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--target-repo") {
      i += 1;
      if (!argv[i]) throw new Error("--target-repo requires a value");
      opts.targetRepo = path.resolve(argv[i]);
    } else if (arg.startsWith("--target-repo=")) {
      opts.targetRepo = path.resolve(arg.slice("--target-repo=".length));
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!opts.evidenceDir) {
      opts.evidenceDir = path.resolve(arg);
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  if (!opts.help) {
    if (!opts.evidenceDir) throw new Error("Missing evidence directory.");
    if (!opts.targetRepo) throw new Error("Missing --target-repo.");
  }
  return opts;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function check(id, status, summary, extra = {}) {
  return {
    id,
    status,
    summary,
    ...extra,
  };
}

function findFirstExisting(candidates) {
  return candidates.find((file) => fs.existsSync(file)) || null;
}

function listFiles(dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    return [];
  }
  return fs.readdirSync(dir).map((name) => path.join(dir, name));
}

function checkEvidenceDir(evidenceDir) {
  if (!fs.existsSync(evidenceDir) || !fs.statSync(evidenceDir).isDirectory()) {
    return check("evidence-dir", "FAIL", `Evidence directory does not exist: ${evidenceDir}`);
  }
  return check("evidence-dir", "PASS", "Evidence directory exists.", { path: evidenceDir });
}

function checkTaskPacket(evidenceDir) {
  const direct = findFirstExisting([
    path.join(evidenceDir, "task-packet.resolved.json"),
    path.join(evidenceDir, "task-packet.json"),
  ]);
  const packetFile = direct || listFiles(evidenceDir).find((file) => file.endsWith(".task-packet.json")) || null;
  if (!packetFile) {
    return check("task-packet", "FAIL", "Missing task packet artifact.");
  }
  try {
    const packet = readJson(packetFile);
    const errors = [];
    if (!packet.lane_id) errors.push("lane_id");
    if (!packet.task?.user_request) errors.push("task.user_request");
    if (!Array.isArray(packet.allowed_files) || packet.allowed_files.length === 0) errors.push("allowed_files");
    if (!Array.isArray(packet.forbidden_files) || packet.forbidden_files.length === 0) errors.push("forbidden_files");
    if (!Array.isArray(packet.validation_commands) || packet.validation_commands.length === 0) errors.push("validation_commands");
    if (errors.length) {
      return check("task-packet", "FAIL", `Task packet is missing required fields: ${errors.join(", ")}`, { path: packetFile });
    }
    return check("task-packet", "PASS", "Task packet artifact is present and has required fields.", {
      path: packetFile,
      lane_id: packet.lane_id,
    });
  } catch (error) {
    return check("task-packet", "FAIL", `Task packet is invalid JSON: ${error.message}`, { path: packetFile });
  }
}

function checkPlan(evidenceDir) {
  const planFile = findFirstExisting([
    path.join(evidenceDir, "plan.md"),
    path.join(evidenceDir, "slice-plan.md"),
    path.join(evidenceDir, "PLAN.md"),
  ]);
  if (!planFile) {
    return check("plan", "FAIL", "Missing plan artifact.");
  }
  const content = fs.readFileSync(planFile, "utf8").trim();
  if (!content) {
    return check("plan", "FAIL", "Plan artifact is empty.", { path: planFile });
  }
  return check("plan", "PASS", "Plan artifact is present.", { path: planFile });
}

function checkLaneResult(evidenceDir) {
  const scorecardPath = path.join(evidenceDir, "model-scorecard.json");
  if (!fs.existsSync(scorecardPath)) {
    return check("lane-result", "FAIL", "Missing model-scorecard.json.", { path: scorecardPath });
  }
  let scorecard;
  try {
    scorecard = readJson(scorecardPath);
  } catch (error) {
    return check("lane-result", "FAIL", `model-scorecard.json is invalid JSON: ${error.message}`, { path: scorecardPath });
  }
  if (!scorecard.lane_id || !scorecard.model_id) {
    return check("lane-result", "FAIL", "Scorecard missing lane_id or model_id.", { path: scorecardPath });
  }

  const result = spawnSync(process.execPath, [
    "workflow/scripts/validate-lane-result.mjs",
    evidenceDir,
    "--lane",
    scorecard.lane_id,
    "--model",
    scorecard.model_id,
    "--json",
  ], {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  let parsed = null;
  try {
    parsed = JSON.parse(result.stdout || "{}");
  } catch {
    parsed = null;
  }
  if (result.status !== 0) {
    return check("lane-result", "FAIL", "validate-lane-result failed.", {
      path: scorecardPath,
      lane_id: scorecard.lane_id,
      model_id: scorecard.model_id,
      errors: parsed?.errors || [result.stderr || result.stdout || "unknown validation failure"],
    });
  }
  return check("lane-result", "PASS", "Lane result validates.", {
    path: scorecardPath,
    lane_id: scorecard.lane_id,
    model_id: scorecard.model_id,
    score: parsed?.score ?? scorecard.score ?? null,
    teach_artifact: scorecard.evidence?.teach_artifact || null,
  });
}

function checkEvidenceArtifacts(evidenceDir) {
  const result = spawnSync(process.execPath, [
    "workflow/scripts/validate-evidence-artifacts.mjs",
    evidenceDir,
    "--require",
    "browser-validation,gate-completion",
    "--json",
  ], {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  let parsed = null;
  try {
    parsed = JSON.parse(result.stdout || "{}");
  } catch {
    parsed = null;
  }
  if (result.status !== 0) {
    return check("browser-proof", "FAIL", "Browser/gate evidence validation failed.", {
      errors: parsed?.errors || [result.stderr || result.stdout || "unknown artifact validation failure"],
    });
  }
  return check("browser-proof", "PASS", "Browser proof and gate completion validate.", {
    validated: parsed?.validated || [],
  });
}

function checkReview(evidenceDir) {
  const reviewFile = findFirstExisting([
    path.join(evidenceDir, "code-review.md"),
    path.join(evidenceDir, "code-review.json"),
    path.join(evidenceDir, "review.md"),
    path.join(evidenceDir, "review.json"),
  ]);
  if (!reviewFile) {
    return check("code-review", "FAIL", "Missing code-review artifact.");
  }
  const content = fs.readFileSync(reviewFile, "utf8").trim();
  if (!content) {
    return check("code-review", "FAIL", "Code-review artifact is empty.", { path: reviewFile });
  }
  if (reviewFile.endsWith(".json")) {
    try {
      const data = JSON.parse(content);
      if (data.status !== "PASS") {
        return check("code-review", "FAIL", `Code-review status is ${data.status}.`, { path: reviewFile });
      }
    } catch (error) {
      return check("code-review", "FAIL", `Code-review JSON is invalid: ${error.message}`, { path: reviewFile });
    }
  } else if (!/(^|\n)\s*(Status|Verdict)\s*:\s*PASS\b/i.test(content)) {
    return check("code-review", "FAIL", "Code-review markdown must include Status: PASS or Verdict: PASS.", { path: reviewFile });
  }
  return check("code-review", "PASS", "Passing code-review artifact is present.", { path: reviewFile });
}

function checkTeachArtifact({ evidenceDir, targetRepo, laneResultCheck }) {
  const candidates = [];
  if (laneResultCheck.teach_artifact) {
    candidates.push(path.join(targetRepo, laneResultCheck.teach_artifact));
    candidates.push(path.join(evidenceDir, laneResultCheck.teach_artifact));
  }
  candidates.push(path.join(evidenceDir, "teach-artifact.md"));
  const teachFile = findFirstExisting(candidates);
  if (!teachFile) {
    return check("teach-artifact", "FAIL", "Missing Teach artifact.");
  }
  const content = fs.readFileSync(teachFile, "utf8").trim();
  if (!content) {
    return check("teach-artifact", "FAIL", "Teach artifact is empty.", { path: teachFile });
  }
  const missing = ["Inputs", "Steps", "Validation", "Rollback"].filter((term) => !content.includes(term));
  if (missing.length) {
    return check("teach-artifact", "FAIL", `Teach artifact is missing required section marker(s): ${missing.join(", ")}`, { path: teachFile });
  }
  return check("teach-artifact", "PASS", "Teach artifact is present and structured.", { path: teachFile });
}

function checkSkillCandidate(evidenceDir) {
  const skillFile = findFirstExisting([
    path.join(evidenceDir, "skill-candidate.md"),
    path.join(evidenceDir, "reusable-skill-candidate.md"),
    path.join(evidenceDir, "skill-candidate.json"),
  ]);
  if (!skillFile) {
    return check("skill-candidate", "FAIL", "Missing reusable skill candidate artifact.");
  }
  const content = fs.readFileSync(skillFile, "utf8").trim();
  if (!content) {
    return check("skill-candidate", "FAIL", "Reusable skill candidate artifact is empty.", { path: skillFile });
  }
  return check("skill-candidate", "PASS", "Reusable skill candidate artifact is present.", { path: skillFile });
}

function checkCleanTargetRepo(targetRepo) {
  if (!fs.existsSync(targetRepo) || !fs.statSync(targetRepo).isDirectory()) {
    return check("clean-target-repo", "FAIL", `Target repo does not exist: ${targetRepo}`);
  }
  const head = spawnSync("git", ["-C", targetRepo, "rev-parse", "--verify", "HEAD"], {
    encoding: "utf8",
  });
  if (head.status !== 0) {
    return check("clean-target-repo", "FAIL", "Target repo has no committed HEAD.", {
      target_repo: targetRepo,
      error: (head.stderr || head.stdout || "").trim(),
    });
  }
  const status = spawnSync("git", ["-C", targetRepo, "status", "--short", "--untracked-files=all"], {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (status.status !== 0) {
    return check("clean-target-repo", "FAIL", "Could not inspect target repo status.", {
      target_repo: targetRepo,
      error: (status.stderr || status.stdout || "").trim(),
    });
  }
  const dirty = status.stdout.trim();
  if (dirty) {
    return check("clean-target-repo", "FAIL", "Target repo is not clean.", {
      target_repo: targetRepo,
      dirty,
    });
  }
  return check("clean-target-repo", "PASS", "Target repo has a committed HEAD and clean worktree.", {
    target_repo: targetRepo,
    head: head.stdout.trim(),
  });
}

function validateProductLoop(opts) {
  const checks = [];
  checks.push(checkEvidenceDir(opts.evidenceDir));
  checks.push(checkTaskPacket(opts.evidenceDir));
  checks.push(checkPlan(opts.evidenceDir));
  const laneResultCheck = checkLaneResult(opts.evidenceDir);
  checks.push(laneResultCheck);
  checks.push(checkEvidenceArtifacts(opts.evidenceDir));
  checks.push(checkReview(opts.evidenceDir));
  checks.push(checkTeachArtifact({
    evidenceDir: opts.evidenceDir,
    targetRepo: opts.targetRepo,
    laneResultCheck,
  }));
  checks.push(checkSkillCandidate(opts.evidenceDir));
  checks.push(checkCleanTargetRepo(opts.targetRepo));

  const status = checks.every((item) => item.status === "PASS") ? "PASS" : "FAIL";
  return {
    command: "validate-product-loop",
    status,
    evidence_dir: opts.evidenceDir,
    target_repo: opts.targetRepo,
    checks,
  };
}

function printReport(report, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${report.status} validate-product-loop\n`);
  for (const item of report.checks) {
    process.stdout.write(`- ${item.status} ${item.id}: ${item.summary}\n`);
  }
}

function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(usage());
      return;
    }
    const report = validateProductLoop(opts);
    printReport(report, opts.json);
    if (report.status !== "PASS") {
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage()}`);
    process.exitCode = 2;
  }
}

main();
