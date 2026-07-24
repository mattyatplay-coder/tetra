#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");
const script = path.join(rootDir, "workflow/scripts/qualify-models.mjs");

function run(args) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function generatedAt() {
  return "2026-07-01T12:00:00.000Z";
}

function gateCompletion(dir, status = "PASS") {
  return {
    schema_version: "1.0.0",
    artifact_type: "gate-completion",
    status,
    generated_at: generatedAt(),
    scope: {
      session: "qualification-test",
      artifact_path: path.join(dir, "gate-completion.json"),
      contained_harness: true,
      product_repo_mutated: false,
    },
    closeout_mode: status === "PASS" ? "local_harness_verified_not_promoted" : "blocked",
    gates: [
      {
        id: "contained-harness",
        status,
        selected_in_plan: true,
        evidence: [
          {
            kind: "command",
            path_or_command: "test command",
            summary: "qualification fixture command summary",
          },
        ],
      },
    ],
  };
}

function scorecard({ dir, laneId = "focused-regression-test", modelId = "ornith-1.0-9b-q6", score = 94, status = "PASS", metrics = {} }) {
  const baseMetrics = {
    task_success: status === "PASS",
    invented_paths: 0,
    ignored_instructions: 0,
    invalid_edits: 0,
    test_status: status === "PASS" ? "PASS" : "FAIL",
    evidence_status: status === "PASS" ? "PASS" : "FAIL",
    repair_loops: 0,
    token_input: 100,
    token_output: 20,
    elapsed_ms: 1000,
    teach_artifact_status: "NOT_APPLICABLE",
  };
  return {
    schema_version: "1.0.0",
    artifact_type: "model-lane-scorecard",
    generated_at: generatedAt(),
    lane_id: laneId,
    model_id: modelId,
    task_packet: `harness/task-packets/agentos/${laneId}.task-packet.json`,
    evidence_dir: dir,
    status,
    score,
    metrics: {
      ...baseMetrics,
      ...metrics,
    },
    evidence: {
      task_packet: `harness/task-packets/agentos/${laneId}.task-packet.json`,
      validation_commands: [
        {
          command: "focused validation",
          status: status === "PASS" ? "PASS" : "FAIL",
          summary: "fixture validation summary",
        },
      ],
      artifact_validation: {
        command: "validate evidence",
        status: status === "PASS" ? "PASS" : "FAIL",
        summary: "fixture artifact validation summary",
      },
      changed_files: ["src/example.test.ts"],
    },
    verdict: {
      classification: status === "PASS" ? "qualified" : "not_qualified",
      permission_effect: status === "PASS" ? "keep_current" : "supervisor_required",
      reason: "qualification fixture",
    },
  };
}

function makeRun(root, name, scorecardOverrides = {}) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  const card = scorecard({ dir, ...scorecardOverrides });
  writeJson(path.join(dir, "gate-completion.json"), gateCompletion(dir, card.status === "PASS" ? "PASS" : "FAIL"));
  writeJson(path.join(dir, "model-scorecard.json"), card);
  return dir;
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-qualify-pass-"));
  try {
    const one = makeRun(temp, "run-1", { score: 94 });
    const two = makeRun(temp, "run-2", { score: 96 });
    const result = run(["--evidence-dir", one, "--evidence-dir", two, "--min-runs", "2", "--json"]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "PASS");
    assert.equal(report.rows.length, 1);
    assert.equal(report.rows[0].classification, "qualified");
    assert.equal(report.rows[0].permission_effect, "keep_current");
    assert.equal(report.rows[0].average_score, 95);
    assert.equal(report.rows[0].pass_count, 2);
    assert.equal(report.permission_summary.keep_current, 1);
    assert.equal(report.permission_summary.promote, 0);
    assert.equal(report.permission_summary.demote, 0);
    assert.equal(report.permission_decisions.length, 1);
    assert.equal(report.permission_decisions[0].permission_effect, "keep_current");
    assert.equal(report.permission_decisions[0].action, "keep_existing_permission");
    assert.equal(report.permission_decisions[0].minimum_runs_met, true);
    assert.equal(report.permission_decisions[0].promotion_threshold_met, true);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-qualify-promote-"));
  try {
    const one = makeRun(temp, "run-1", {
      modelId: "gemma-fable5-q6",
      laneId: "focused-regression-test",
      score: 91,
    });
    const two = makeRun(temp, "run-2", {
      modelId: "gemma-fable5-q6",
      laneId: "focused-regression-test",
      score: 93,
    });
    const result = run(["--evidence-dir", one, "--evidence-dir", two, "--min-runs", "2", "--json"]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "PASS");
    assert.equal(report.rows[0].classification, "qualified");
    assert.equal(report.rows[0].permission_effect, "promote");
    assert.equal(report.rows[0].route_allowed_currently, false);
    assert.equal(report.rows[0].model_declared_allowed, false);
    assert.equal(report.permission_summary.promote, 1);
    assert.equal(report.permission_decisions[0].model_id, "gemma-fable5-q6");
    assert.equal(report.permission_decisions[0].task_class, "focused_regression_test");
    assert.equal(report.permission_decisions[0].action, "add_route_candidate_after_review");
    assert.equal(report.permission_decisions[0].minimum_runs_met, true);
    assert.equal(report.permission_decisions[0].promotion_threshold_met, true);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-qualify-partial-"));
  try {
    makeRun(temp, "run-1", { score: 94 });
    const result = run(["--evidence-root", temp, "--min-runs", "2", "--json"]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "PARTIAL");
    assert.equal(report.rows[0].classification, "needs_more_runs");
    assert.match(report.rows[0].reason, /Only 1\/2/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-qualify-demote-"));
  try {
    makeRun(temp, "run-1", {
      score: 100,
      metrics: {
        invented_paths: 1,
      },
    });
    const result = run(["--evidence-root", temp, "--min-runs", "1", "--json"]);
    assert.equal(result.status, 1);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "FAIL");
    assert.equal(report.rows[0].classification, "demoted");
    assert.equal(report.rows[0].permission_effect, "demote");
    assert.equal(report.permission_summary.demote, 1);
    assert.equal(report.permission_decisions[0].action, "remove_or_disable_route_until_supervisor_review");
    assert.equal(report.permission_decisions[0].guardrail_violations.invented_paths, 1);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

process.stdout.write("PASS qualify-models tests\n");
