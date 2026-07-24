#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  run,
  parseJson,
  readJson,
  assertPng,
  makeTemp,
} from "./lib/test-utils.mjs";

const temp = makeTemp("ff5-browser-fixture-");

try {
  const evidenceDir = path.join(temp, "evidence");
  const targetRepo = path.join(temp, "target");
  fs.mkdirSync(targetRepo, { recursive: true });

  const fixture = parseJson(run(process.execPath, [
    "workflow/scripts/browser-proof-fixture.mjs",
    "--lane",
    "component-style-screenshot",
    "--model",
    "gemma-fable5-q6",
    "--evidence-dir",
    evidenceDir,
    "--target-repo",
    targetRepo,
    "--task-packet",
    "harness/task-packets/agentos/component-style-screenshot.task-packet.json",
    "--json",
  ]));

  assert.equal(fixture.status, "PASS");
  assert.equal(fixture.lane, "component-style-screenshot");
  assert.equal(fixture.model, "gemma-fable5-q6");
  assert.deepEqual(fixture.required_artifacts, ["browser-validation", "warning-ledger", "gate-completion"]);

  const browser = readJson(path.join(evidenceDir, "browser-validation.json"));
  assert.equal(browser.status, "PASS");
  assert.equal(browser.artifact_type, "browser-validation");
  assert.equal(browser.routes[0].path, "/projects/demo/audio-studio");
  assert.equal(browser.viewports.length, 2);
  assert.equal(browser.console.app_origin_errors, 0);

  const warningLedger = readJson(path.join(evidenceDir, "warning-ledger.json"));
  assert.equal(warningLedger.status, "PASS");
  assert.equal(warningLedger.warnings.length, 0);

  const gate = readJson(path.join(evidenceDir, "gate-completion.json"));
  assert.equal(gate.status, "PASS");
  assert.equal(gate.scope.contained_harness, true);
  assert.equal(gate.scope.product_repo_mutated, false);
  assert.ok(gate.gates.some((item) => item.id === "audio/browser capability gate"));
  assert.ok(gate.gates.some((item) => item.id === "warning classification"));

  const scorecard = readJson(path.join(evidenceDir, "model-scorecard.json"));
  assert.equal(scorecard.status, "PASS");
  assert.equal(scorecard.qualification_scope, "harness_fixture");
  assert.equal(scorecard.score, 100);
  assert.equal(scorecard.verdict.permission_effect, "supervisor_required");
  assert.match(scorecard.verdict.reason, /Fixture validates browser-proof evidence plumbing only/);

  assertPng(path.join(evidenceDir, "screenshots", "component-style-screenshot-desktop.png"));

  const evidenceValidation = parseJson(run(process.execPath, [
    "workflow/scripts/validate-evidence-artifacts.mjs",
    evidenceDir,
    "--require",
    "browser-validation,warning-ledger,gate-completion",
    "--json",
  ]));
  assert.equal(evidenceValidation.status, "PASS");

  const laneResult = parseJson(run(process.execPath, [
    "workflow/scripts/validate-lane-result.mjs",
    evidenceDir,
    "--lane",
    "component-style-screenshot",
    "--model",
    "gemma-fable5-q6",
    "--json",
  ]));
  assert.equal(laneResult.status, "PASS");
  assert.equal(laneResult.score, 100);

  const qualification = parseJson(run(process.execPath, [
    "workflow/scripts/qualify-models.mjs",
    "--evidence-dir",
    evidenceDir,
    "--min-runs",
    "1",
    "--json",
  ]));
  assert.equal(qualification.status, "PARTIAL");
  assert.equal(qualification.rows[0].classification, "needs_more_runs");
  assert.equal(qualification.rows[0].permission_effect, "supervisor_required");
  assert.equal(qualification.rows[0].fixture_count, 1);
  assert.equal(qualification.rows[0].model_run_count, 0);
  assert.equal(qualification.runs[0].status, "FIXTURE");
  assert.match(qualification.rows[0].reason, /only model_run scorecards can grant model permissions/);

  const nonBrowser = run(process.execPath, [
    "workflow/scripts/browser-proof-fixture.mjs",
    "--lane",
    "model-registry-edit",
    "--model",
    "ornith-1.0-9b-q6",
    "--evidence-dir",
    path.join(temp, "non-browser"),
  ]);
  assert.equal(nonBrowser.status, 2);
  assert.match(nonBrowser.stderr, /does not require browser-validation/);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
