#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-local-lane-"));
const targetRepo = path.join(temp, "repo");
const evidenceDir = path.join(temp, "evidence");
const packetPath = path.join(temp, "focused-regression-test.task-packet.json");
const pngOnePixelRed = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR42mP8z8BQDwAFgwJ/l1V9lgAAAABJRU5ErkJggg==";

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: options.cwd || rootDir,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
    env: options.env || process.env,
  });
}

function discoveryEvidence(summary) {
  return [{
    source: "workflow/scripts/test-local-lane-runner.mjs",
    summary,
  }];
}

function writeFakePlaywright(projectDir, bodyText = "Interface Click Sounds Browser Proof") {
  const moduleDir = path.join(projectDir, "node_modules", "playwright");
  fs.mkdirSync(moduleDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, "package.json"), "{\"private\":true}\n");
  fs.writeFileSync(path.join(moduleDir, "index.js"), `
const fs = require("fs");
const png = Buffer.from("${pngOnePixelRed}", "base64");
class FakePage {
  constructor() { this.viewport = { width: 1440, height: 900 }; }
  on() {}
  async setViewportSize(viewport) { this.viewport = viewport; }
  async goto() { return { ok: () => true, status: () => 200 }; }
  async waitForTimeout() {}
  locator() { return { textContent: async () => ${JSON.stringify(bodyText)} }; }
  getByText() { return { first: () => ({ click: async () => {} }) }; }
  async evaluate() {
    return { scroll_width: this.viewport.width, viewport_width: this.viewport.width, canvas_width: null, canvas_height: null };
  }
  async screenshot(options) { fs.writeFileSync(options.path, png); }
  async close() {}
}
module.exports = {
  chromium: {
    launch: async () => ({
      newContext: async () => ({ newPage: async () => new FakePage(), close: async () => {} }),
      close: async () => {},
    }),
  },
};
`);
}

try {
  fs.mkdirSync(path.join(targetRepo, "src"), { recursive: true });
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.writeFileSync(path.join(targetRepo, "src/example.txt"), "alpha\n");

  assert.equal(run("git", ["init"], { cwd: targetRepo }).status, 0);
  assert.equal(run("git", ["add", "src/example.txt"], { cwd: targetRepo }).status, 0);

  fs.writeFileSync(packetPath, `${JSON.stringify({
    schema_version: "1.0.0",
    lane_id: "focused-regression-test",
    target_repo: targetRepo,
    evidence_dir: evidenceDir,
    task: {
      summary: "Add a focused regression fixture change.",
      user_request: "Replace alpha with beta in the approved fixture.",
    },
    discovery_evidence: discoveryEvidence("Fixture models the required Recall/Research grounding before a bounded edit."),
    allowed_files: [
      {
        path: "src/example.txt",
        state: "existing",
      },
    ],
    forbidden_files: [".env", "src/forbidden.txt", "package-lock.json", "node_modules"],
    validation_commands: [
      {
        command: "node -e \"const fs=require('fs'); if (!fs.readFileSync('src/example.txt','utf8').includes('beta')) process.exit(1)\"",
        cwd: targetRepo,
        required: true,
      },
      {
        command: "git diff -- src/example.txt",
        cwd: targetRepo,
        required: true,
      },
    ],
    required_artifacts: ["gate-completion"],
    success_criteria: [
      "The approved fixture contains beta.",
      "Only the approved file changed.",
    ],
  }, null, 2)}\n`);

  const result = run(process.execPath, [
    "workflow/scripts/ff5-runtime.mjs",
    "run-lane",
    "focused-regression-test",
    "--model",
    "ornith-1.0-9b-q6",
    "--evidence-dir",
    evidenceDir,
    "--target-repo",
    targetRepo,
    "--task-packet",
    packetPath,
    "--json",
  ], {
    env: {
      ...process.env,
      FF5_ENABLE_LAUNCH: "1",
      FF5_LOCAL_FILEOPS_MOCK_RESPONSE: JSON.stringify({
        status: "PROPOSE_CHANGES",
        reason: "approved exact edit",
        operations: [
          {
            op: "replace_exact",
            path: "src/example.txt",
            old: "alpha\n",
            new: "beta\n",
          },
        ],
      }),
    },
  });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "PASS");
  assert.equal(report.post_run.status, "PASS");
  assert.equal(fs.readFileSync(path.join(targetRepo, "src/example.txt"), "utf8"), "beta\n");

  const gate = JSON.parse(fs.readFileSync(path.join(evidenceDir, "gate-completion.json"), "utf8"));
  assert.equal(gate.status, "PASS");
  const scorecard = JSON.parse(fs.readFileSync(path.join(evidenceDir, "model-scorecard.json"), "utf8"));
  assert.equal(scorecard.status, "PASS");
  assert.equal(scorecard.score, 100);
  assert.deepEqual(scorecard.evidence.changed_files, ["src/example.txt"]);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

{
  const browserTemp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-local-lane-browser-"));
  const browserRepo = path.join(browserTemp, "repo");
  const browserEvidence = path.join(browserTemp, "evidence");
  const browserPacket = path.join(browserTemp, "ui-copy-control-tweak.task-packet.json");
  const playwrightDir = path.join(browserTemp, "playwright");

  try {
    fs.mkdirSync(path.join(browserRepo, "frontend/src/app/settings/preferences"), { recursive: true });
    fs.mkdirSync(browserEvidence, { recursive: true });
    fs.writeFileSync(path.join(browserRepo, "frontend/src/app/settings/preferences/page.tsx"), "export const label = 'UI Click Sounds';\n");
    writeFakePlaywright(playwrightDir);
    assert.equal(run("git", ["init"], { cwd: browserRepo }).status, 0);
    assert.equal(run("git", ["add", "frontend/src/app/settings/preferences/page.tsx"], { cwd: browserRepo }).status, 0);
    assert.equal(run("git", [
      "-c",
      "user.name=FF5 Test",
      "-c",
      "user.email=ff5@example.invalid",
      "commit",
      "-m",
      "init",
    ], { cwd: browserRepo }).status, 0);

    fs.writeFileSync(browserPacket, `${JSON.stringify({
      schema_version: "1.0.0",
      lane_id: "ui-copy-control-tweak",
      target_repo: browserRepo,
      evidence_dir: browserEvidence,
      task: {
        summary: "Change preferences copy.",
        user_request: "Change UI Click Sounds to Interface Click Sounds.",
      },
      discovery_evidence: discoveryEvidence("Fixture models the required Recall/Research grounding before a bounded UI edit."),
      allowed_files: [
        {
          path: "frontend/src/app/settings/preferences/page.tsx",
          state: "existing",
        },
      ],
      forbidden_files: [".env", "frontend/package-lock.json", "frontend/src/lib/stores/usePreferencesStore.ts", "node_modules"],
      validation_commands: [
        {
          command: "grep -n \"Interface Click Sounds\" frontend/src/app/settings/preferences/page.tsx",
          cwd: browserRepo,
          required: true,
        },
        {
          command: "git diff -- frontend/src/app/settings/preferences/page.tsx",
          cwd: browserRepo,
          required: true,
        },
      ],
      required_artifacts: ["browser-validation", "gate-completion"],
      success_criteria: [
        "The visible label reads Interface Click Sounds.",
        "Browser proof artifact validates.",
      ],
    }, null, 2)}\n`);

    const result = run(process.execPath, [
      "workflow/scripts/ff5-runtime.mjs",
      "run-lane",
      "ui-copy-control-tweak",
      "--model",
      "gemma-fable5-q6",
      "--evidence-dir",
      browserEvidence,
      "--target-repo",
      browserRepo,
      "--task-packet",
      browserPacket,
      "--browser-proof-base-url",
      "http://127.0.0.1:38888",
      "--browser-proof-route",
      "/settings/preferences",
      "--browser-proof-playwright-dir",
      playwrightDir,
      "--browser-proof-expect-text",
      "Interface Click Sounds",
      "--json",
    ], {
      env: {
        ...process.env,
        FF5_ENABLE_LAUNCH: "1",
        FF5_LOCAL_FILEOPS_MOCK_RESPONSE: JSON.stringify({
          status: "PROPOSE_CHANGES",
          reason: "approved copy edit",
          operations: [
            {
              op: "replace_exact",
              path: "frontend/src/app/settings/preferences/page.tsx",
              old: "export const label = 'UI Click Sounds';\n",
              new: "export const label = 'Interface Click Sounds';\n",
            },
          ],
        }),
      },
    });

    assert.equal(result.status, 0, result.stderr || result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "PASS");
    assert.equal(report.post_run.status, "PASS");
    assert.equal(report.post_run.browser_proof.status, "PASS");
    assert.deepEqual(report.post_run.changed_files, ["frontend/src/app/settings/preferences/page.tsx"]);
    const browserValidation = JSON.parse(fs.readFileSync(path.join(browserEvidence, "browser-validation.json"), "utf8"));
    assert.equal(browserValidation.status, "PASS");
    const gate = JSON.parse(fs.readFileSync(path.join(browserEvidence, "gate-completion.json"), "utf8"));
    assert.equal(gate.status, "PASS");
    assert.ok(gate.gates.some((item) => item.id === "audio/browser capability gate" && item.status === "PASS"));
    const scorecard = JSON.parse(fs.readFileSync(path.join(browserEvidence, "model-scorecard.json"), "utf8"));
    assert.equal(scorecard.status, "PASS");
    assert.equal(scorecard.qualification_scope || "model_run", "model_run");
    assert.equal(scorecard.metrics.evidence_status, "PASS");
  } finally {
    fs.rmSync(browserTemp, { recursive: true, force: true });
  }
}

{
  const teachTemp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-local-lane-teach-"));
  const teachRepo = path.join(teachTemp, "repo");
  const teachEvidence = path.join(teachTemp, "evidence");
  const teachPacket = path.join(teachTemp, "teach-artifact-generation.task-packet.json");
  const teachPath = "docs/teach/model-registry-hidden-model.md";

  try {
    fs.mkdirSync(path.join(teachRepo, "docs/teach"), { recursive: true });
    fs.mkdirSync(teachEvidence, { recursive: true });
    assert.equal(run("git", ["init"], { cwd: teachRepo }).status, 0);
    fs.writeFileSync(path.join(teachRepo, ".gitkeep"), "\n");
    assert.equal(run("git", ["add", ".gitkeep"], { cwd: teachRepo }).status, 0);
    assert.equal(run("git", [
      "-c",
      "user.name=FF5 Test",
      "-c",
      "user.email=ff5@example.invalid",
      "commit",
      "-m",
      "init",
    ], { cwd: teachRepo }).status, 0);

    const teachContent = [
      "# Hide A Model From Visible Registry",
      "",
      "## Inputs",
      "- model id",
      "",
      "## Steps",
      "1. Keep the entry in ALL_MODELS.",
      "2. Add the id to HIDDEN_MODEL_IDS.",
      "3. Prove VISIBLE_MODELS excludes it.",
      "",
      "## Validation",
      "- Run the focused registry test.",
      "",
      "## Rollback",
      "- Remove the id from HIDDEN_MODEL_IDS.",
      "",
    ].join("\n");

    fs.writeFileSync(teachPacket, `${JSON.stringify({
      schema_version: "1.0.0",
      lane_id: "teach-artifact-generation",
      target_repo: teachRepo,
      evidence_dir: teachEvidence,
      task: {
        summary: "Write a reusable Teach manual.",
        user_request: "Create a Teach artifact for hiding a model from VISIBLE_MODELS.",
      },
      discovery_evidence: discoveryEvidence("Fixture models the required Recall/Research grounding before a bounded Teach artifact edit."),
      allowed_files: [
        {
          path: teachPath,
          state: "new",
        },
      ],
      forbidden_files: [".env", "frontend/src/lib/ModelRegistry.ts", "node_modules"],
      validation_commands: [
        {
          command: `test -s ${teachPath}`,
          cwd: teachRepo,
          required: true,
        },
        {
          command: `node -e "const fs=require('fs'); const s=fs.readFileSync('${teachPath}','utf8'); for (const term of ['Inputs','Steps','Validation','Rollback','ALL_MODELS','VISIBLE_MODELS','HIDDEN_MODEL_IDS']) if (!s.includes(term)) process.exit(1)"`,
          cwd: teachRepo,
          required: true,
        },
      ],
      required_artifacts: ["gate-completion"],
      success_criteria: [
        "The Teach artifact explains inputs, steps, validation, and rollback.",
        "The Teach artifact records ALL_MODELS, VISIBLE_MODELS, and HIDDEN_MODEL_IDS.",
      ],
    }, null, 2)}\n`);

    const result = run(process.execPath, [
      "workflow/scripts/ff5-runtime.mjs",
      "run-lane",
      "teach-artifact-generation",
      "--model",
      "gemma-fable5-q6",
      "--evidence-dir",
      teachEvidence,
      "--target-repo",
      teachRepo,
      "--task-packet",
      teachPacket,
      "--json",
    ], {
      env: {
        ...process.env,
        FF5_ENABLE_LAUNCH: "1",
        FF5_LOCAL_FILEOPS_MOCK_RESPONSE: JSON.stringify({
          status: "PROPOSE_CHANGES",
          reason: "write approved teach artifact",
          operations: [
            {
              op: "write_file",
              path: teachPath,
              content: teachContent,
            },
          ],
        }),
      },
    });

    assert.equal(result.status, 0, result.stderr || result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "PASS");
    const scorecard = JSON.parse(fs.readFileSync(path.join(teachEvidence, "model-scorecard.json"), "utf8"));
    assert.equal(scorecard.metrics.teach_artifact_status, "PASS");
    assert.equal(scorecard.evidence.teach_artifact, teachPath);
    assert.deepEqual(scorecard.evidence.changed_files, [teachPath]);
  } finally {
    fs.rmSync(teachTemp, { recursive: true, force: true });
  }
}

{
  const ignoredTemp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-local-lane-ignored-"));
  const ignoredRepo = path.join(ignoredTemp, "repo");
  const ignoredEvidence = path.join(ignoredTemp, "evidence");
  const ignoredPacket = path.join(ignoredTemp, "repo-housekeeping.task-packet.json");

  try {
    fs.mkdirSync(path.join(ignoredRepo, "docs"), { recursive: true });
    fs.mkdirSync(ignoredEvidence, { recursive: true });
    fs.writeFileSync(path.join(ignoredRepo, ".gitignore"), "docs/*\n");
    assert.equal(run("git", ["init"], { cwd: ignoredRepo }).status, 0);
    assert.equal(run("git", ["add", ".gitignore"], { cwd: ignoredRepo }).status, 0);
    assert.equal(run("git", [
      "-c",
      "user.name=FF5 Test",
      "-c",
      "user.email=ff5@example.invalid",
      "commit",
      "-m",
      "init",
    ], { cwd: ignoredRepo }).status, 0);

    fs.writeFileSync(ignoredPacket, `${JSON.stringify({
      schema_version: "1.0.0",
      lane_id: "focused-regression-test",
      target_repo: ignoredRepo,
      evidence_dir: ignoredEvidence,
      task: {
        summary: "Create an ignored docs file.",
        user_request: "Create docs/README.md even though docs files are ignored by Git.",
      },
      discovery_evidence: discoveryEvidence("Fixture models the required Recall/Research grounding before a bounded docs edit."),
      allowed_files: [
        {
          path: "docs/README.md",
          state: "new",
        },
      ],
      forbidden_files: [".env", "src/forbidden.txt", "package-lock.json", "node_modules"],
      validation_commands: [
        {
          command: "test -s docs/README.md",
          cwd: ignoredRepo,
          required: true,
        },
      ],
      required_artifacts: ["gate-completion"],
      success_criteria: [
        "The ignored docs file exists and is listed in the scorecard changed_files ledger.",
      ],
    }, null, 2)}\n`);

    const result = run(process.execPath, [
      "workflow/scripts/ff5-runtime.mjs",
      "run-lane",
      "focused-regression-test",
      "--model",
      "ornith-1.0-9b-q6",
      "--evidence-dir",
      ignoredEvidence,
      "--target-repo",
      ignoredRepo,
      "--task-packet",
      ignoredPacket,
      "--json",
    ], {
      env: {
        ...process.env,
        FF5_ENABLE_LAUNCH: "1",
        FF5_LOCAL_FILEOPS_MOCK_RESPONSE: JSON.stringify({
          status: "PROPOSE_CHANGES",
          reason: "write approved ignored file",
          operations: [
            {
              op: "write_file",
              path: "docs/README.md",
              content: "ignored but allowed\n",
            },
          ],
        }),
      },
    });

    assert.equal(result.status, 0, result.stderr || result.stdout);
    const report = JSON.parse(result.stdout);
    assert.equal(report.status, "PASS");
    const scorecard = JSON.parse(fs.readFileSync(path.join(ignoredEvidence, "model-scorecard.json"), "utf8"));
    assert.deepEqual(scorecard.evidence.changed_files, ["docs/README.md"]);
  } finally {
    fs.rmSync(ignoredTemp, { recursive: true, force: true });
  }
}

process.stdout.write("PASS local-lane-runner tests\n");
