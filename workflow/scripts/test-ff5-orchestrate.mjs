#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { validateRewardRows } from "../../harness/autoresearch-fixture/run-attempts.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");

function run(args, options = {}) {
  return spawnSync(process.execPath, ["workflow/scripts/ff5-orchestrate.mjs", ...args], {
    cwd: rootDir,
    encoding: "utf8",
    env: options.env || process.env,
    maxBuffer: 20 * 1024 * 1024,
  });
}

function parseJson(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

function copyFixture(dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const name of ["README.md", "train.py", "evaluate.py", "run-attempts.mjs"]) {
    fs.copyFileSync(path.join(rootDir, "harness/autoresearch-fixture", name), path.join(dest, name));
  }
}

{
  const evidenceDir = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-orchestrate-"));
  try {
    const report = parseJson(run([
      "--request",
      "Improve the fixture metric without broad edits",
      "--task-class",
      "research_loop_metric_optimization",
      "--lane",
      "autoresearch-loop",
      "--model",
      "claude-sonnet",
      "--evidence-dir",
      evidenceDir,
      "--dry-run",
      "--json",
    ]));
    assert.equal(report.status, "DRY_RUN");
    for (const artifactPath of Object.values(report.artifacts)) {
      assert.ok(fs.existsSync(artifactPath), artifactPath);
    }
    const workflowRun = JSON.parse(fs.readFileSync(path.join(evidenceDir, "workflow-run.json"), "utf8"));
    const accessList = JSON.parse(fs.readFileSync(path.join(evidenceDir, "access-list.json"), "utf8"));
    const decision = JSON.parse(fs.readFileSync(path.join(evidenceDir, "conductor-decision.json"), "utf8"));
    assert.equal(workflowRun.not_sakana_fugu_runtime, true);
    assert.equal(decision.not_sakana_fugu_runtime, true);
    assert.equal(decision.permission_effect, "supervisor_required");
    assert.equal(workflowRun.steps.length, accessList.entries.length);
    for (const step of workflowRun.steps) {
      assert.ok(step.model_id);
      assert.ok(step.lead_agent);
      assert.ok(step.allowed_inputs.length > 0);
      assert.ok(step.write_scope.length > 0);
      assert.ok(step.required_artifacts.length > 0);
      assert.ok(step.stop_conditions.length > 0);
    }
    assert.match(fs.readFileSync(path.join(evidenceDir, "trajectory.jsonl"), "utf8"), /workflow_graph_created/);
    assert.equal(fs.readFileSync(path.join(evidenceDir, "reward-ledger.tsv"), "utf8"), "attempt\tmetric\tstatus\tdescription\n");
  } finally {
    fs.rmSync(evidenceDir, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-autoresearch-fixture-"));
  const fixtureDir = path.join(temp, "fixture");
  const evidenceDir = path.join(temp, "evidence");
  copyFixture(fixtureDir);
  try {
    const result = spawnSync(process.execPath, [
      path.join(fixtureDir, "run-attempts.mjs"),
      "--fixture-dir",
      fixtureDir,
      "--evidence-dir",
      evidenceDir,
    ], {
      cwd: rootDir,
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const ledger = fs.readFileSync(path.join(evidenceDir, "reward-ledger.tsv"), "utf8");
    assert.match(ledger, /BASELINE/);
    assert.match(ledger, /KEEP/);
    assert.match(ledger, /DISCARD/);
    assert.match(ledger, /CRASH/);
    assert.match(fs.readFileSync(path.join(fixtureDir, "train.py"), "utf8"), /METRIC = 0.9/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

assert.throws(() => validateRewardRows([
  { attempt: 0, metric: 1.0, status: "BASELINE", description: "base" },
  { attempt: 1, metric: 1.2, status: "KEEP", description: "worse keep" },
]), /KEEP must improve/);

assert.throws(() => validateRewardRows([
  { attempt: 0, metric: 1.0, status: "BASELINE", description: "base" },
  { attempt: 1, metric: 0.9, status: "BOGUS", description: "bad" },
]), /unknown reward status/);

assert.throws(() => validateRewardRows([
  { attempt: 0, metric: 1.0, status: "BASELINE", description: "base" },
  { attempt: 1, metric: 0.9, status: "CRASH", description: "bad crash" },
]), /CRASH must not carry/);

process.stdout.write("PASS ff5-orchestrate tests\n");
