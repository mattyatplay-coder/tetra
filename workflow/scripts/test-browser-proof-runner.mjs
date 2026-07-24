#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");

const pngOnePixelRed = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR42mP8z8BQDwAFgwJ/l1V9lgAAAABJRU5ErkJggg==";

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: options.cwd || rootDir,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
}

function parseJson(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeFakePlaywright(projectDir, options = {}) {
  const bodyText = options.bodyText || "FF5 Browser Proof Panel Interface Click Sounds";
  const moduleDir = path.join(projectDir, "node_modules", "playwright");
  fs.mkdirSync(moduleDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, "package.json"), "{\"private\":true}\n");
  fs.writeFileSync(path.join(moduleDir, "index.js"), `
const fs = require("fs");
const png = Buffer.from("${pngOnePixelRed}", "base64");
const bodyText = ${JSON.stringify(bodyText)};

class FakePage {
  constructor() {
    this.viewport = { width: 1440, height: 900 };
  }
  on() {}
  async setViewportSize(viewport) {
    this.viewport = viewport;
  }
  async goto() {
    return { ok: () => true, status: () => 200 };
  }
  async waitForTimeout() {}
  locator() {
    return { textContent: async () => bodyText };
  }
  getByText() {
    return { first: () => ({ click: async () => {} }) };
  }
  async evaluate() {
    return {
      scroll_width: this.viewport.width,
      viewport_width: this.viewport.width,
      canvas_width: null,
      canvas_height: null,
    };
  }
  async screenshot(options) {
    fs.writeFileSync(options.path, png);
  }
  async close() {}
}

module.exports = {
  chromium: {
    launch: async () => ({
      newContext: async () => ({
        newPage: async () => new FakePage(),
        close: async () => {},
      }),
      close: async () => {},
    }),
  },
};
`);
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-browser-runner-"));

try {
  const targetRepo = path.join(temp, "target");
  const playwrightDir = path.join(temp, "playwright-project");
  const evidenceDir = path.join(temp, "evidence");
  fs.mkdirSync(targetRepo, { recursive: true });
  writeFakePlaywright(playwrightDir);

  const result = parseJson(run(process.execPath, [
    "workflow/scripts/browser-proof-runner.mjs",
    "--lane",
    "component-style-screenshot",
    "--model",
    "gemma-fable5-q6",
    "--evidence-dir",
    evidenceDir,
    "--target-repo",
    targetRepo,
    "--playwright-dir",
    playwrightDir,
    "--base-url",
    "http://127.0.0.1:38888",
    "--route",
    "/proof",
    "--expect-text",
    "Interface Click Sounds",
    "--click-text",
    "Browser Proof",
    "--json",
  ]));

  assert.equal(result.status, "PASS");
  assert.equal(result.command, "browser-proof-runner");
  assert.equal(result.playwright_dir, playwrightDir);
  assert.equal(result.artifacts.screenshots.length, 2);

  const browser = readJson(path.join(evidenceDir, "browser-validation.json"));
  assert.equal(browser.status, "PASS");
  assert.equal(browser.routes.length, 2);
  assert.equal(browser.viewports.length, 2);
  assert.ok(browser.actions.some((item) => item.name === "expect-text:Interface Click Sounds"));
  assert.ok(browser.actions.some((item) => item.name === "click-text:Browser Proof"));
  assert.equal(browser.console.app_origin_errors, 0);

  const warningLedger = readJson(path.join(evidenceDir, "warning-ledger.json"));
  assert.equal(warningLedger.status, "PASS");
  assert.equal(warningLedger.warnings.length, 0);

  const scorecard = readJson(path.join(evidenceDir, "model-scorecard.json"));
  assert.equal(scorecard.status, "PASS");
  assert.equal(scorecard.qualification_scope, "proof_only");
  assert.equal(scorecard.verdict.permission_effect, "supervisor_required");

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

  const qualification = parseJson(run(process.execPath, [
    "workflow/scripts/qualify-models.mjs",
    "--evidence-dir",
    evidenceDir,
    "--min-runs",
    "1",
    "--json",
  ]));
  assert.equal(qualification.status, "PARTIAL");
  assert.equal(qualification.rows[0].model_run_count, 0);
  assert.equal(qualification.rows[0].proof_only_count, 1);
  assert.equal(qualification.rows[0].permission_effect, "supervisor_required");
  assert.equal(qualification.runs[0].status, "PROOF");
  assert.match(qualification.rows[0].reason, /only model_run scorecards can grant model permissions/);

  const loadingPlaywrightDir = path.join(temp, "loading-playwright-project");
  const loadingEvidenceDir = path.join(temp, "loading-evidence");
  writeFakePlaywright(loadingPlaywrightDir, { bodyText: "Loading" });
  const loadingResult = run(process.execPath, [
    "workflow/scripts/browser-proof-runner.mjs",
    "--lane",
    "component-style-screenshot",
    "--model",
    "gemma-fable5-q6",
    "--evidence-dir",
    loadingEvidenceDir,
    "--target-repo",
    targetRepo,
    "--playwright-dir",
    loadingPlaywrightDir,
    "--base-url",
    "http://127.0.0.1:38888",
    "--route",
    "/protected-proof",
    "--expect-text",
    "Interface Click Sounds",
    "--json",
  ]);
  assert.equal(loadingResult.status, 1);
  const loadingReport = JSON.parse(loadingResult.stdout);
  assert.equal(loadingReport.status, "FAIL");

  const loadingBrowser = readJson(path.join(loadingEvidenceDir, "browser-validation.json"));
  assert.equal(loadingBrowser.status, "FAIL");
  assert.ok(loadingBrowser.warnings.some((item) => item.id === "browser-route-content-desktop" && item.classification === "blocker"));
  assert.ok(loadingBrowser.actions.some((item) => /route_content_classification=auth_or_loading_blocker/.test(item.notes || "")));

  const loadingWarnings = readJson(path.join(loadingEvidenceDir, "warning-ledger.json"));
  assert.equal(loadingWarnings.status, "FAIL");
  assert.ok(loadingWarnings.warnings.some((item) => item.id === "browser-route-content-desktop" && /loading\/auth shell/.test(item.message)));
  assert.ok(loadingWarnings.warnings.every((item) => item.status === "open"));

  const loadingShapeValidation = parseJson(run(process.execPath, [
    "workflow/scripts/validate-evidence-artifacts.mjs",
    loadingEvidenceDir,
    "--require",
    "browser-validation,warning-ledger,gate-completion",
    "--allow-nonpass",
    "--json",
  ]));
  assert.equal(loadingShapeValidation.status, "PASS");

  const nonBrowser = run(process.execPath, [
    "workflow/scripts/browser-proof-runner.mjs",
    "--lane",
    "model-registry-edit",
    "--model",
    "ornith-1.0-9b-q6",
    "--evidence-dir",
    path.join(temp, "non-browser"),
    "--target-repo",
    targetRepo,
    "--playwright-dir",
    playwrightDir,
  ]);
  assert.equal(nonBrowser.status, 2);
  assert.match(nonBrowser.stderr, /does not require browser-validation/);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
