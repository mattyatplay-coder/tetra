#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");
const validator = path.join(rootDir, "workflow/scripts/validate-product-loop.mjs");

function run(args) {
  return spawnSync(process.execPath, [validator, ...args], {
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

function initTargetRepo(repo) {
  fs.mkdirSync(path.join(repo, "docs/teach"), { recursive: true });
  fs.mkdirSync(path.join(repo, "frontend/src/app/settings/preferences"), { recursive: true });
  fs.writeFileSync(path.join(repo, "frontend/src/app/settings/preferences/page.tsx"), "export default function Page(){return 'Interface Click Sounds'};\n");
  fs.writeFileSync(path.join(repo, "docs/teach/ui-copy-control-tweak.md"), [
    "# UI Copy Control Tweak",
    "",
    "## Inputs",
    "- Target UI file and exact old/new copy.",
    "",
    "## Steps",
    "1. Inspect the allowed file.",
    "2. Replace the exact label only.",
    "",
    "## Validation",
    "- Run the focused static check.",
    "- Capture browser proof.",
    "",
    "## Rollback",
    "- Revert the exact label change.",
    "",
  ].join("\n"));
  assert.equal(spawnSync("git", ["init"], { cwd: repo, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", ["add", "."], { cwd: repo, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", [
    "-c",
    "user.name=FF5 Test",
    "-c",
    "user.email=ff5@example.invalid",
    "commit",
    "-m",
    "product loop fixture",
  ], { cwd: repo, encoding: "utf8" }).status, 0);
}

function taskPacket(targetRepo, evidenceDir) {
  return {
    schema_version: "1.0.0",
    lane_id: "ui-copy-control-tweak",
    target_repo: targetRepo,
    evidence_dir: evidenceDir,
    task: {
      summary: "Fixture UI copy tweak.",
      user_request: "Change the visible label to Interface Click Sounds.",
    },
    allowed_files: [
      {
        path: "frontend/src/app/settings/preferences/page.tsx",
        state: "existing",
      },
    ],
    forbidden_files: [".env", "frontend/package-lock.json", "node_modules"],
    validation_commands: [
      {
        command: "test -s frontend/src/app/settings/preferences/page.tsx",
        cwd: targetRepo,
        required: true,
      },
    ],
    required_artifacts: ["browser-validation", "gate-completion"],
    success_criteria: ["Browser proof and focused validation pass."],
  };
}

function gateCompletion(evidenceDir) {
  return {
    schema_version: "1.0.0",
    artifact_type: "gate-completion",
    status: "PASS",
    generated_at: generatedAt(),
    scope: {
      session: "product-loop-test",
      artifact_path: path.join(evidenceDir, "gate-completion.json"),
      contained_harness: false,
      product_repo_mutated: true,
    },
    closeout_mode: "product_promotion",
    gates: [
      {
        id: "other",
        status: "PASS",
        selected_in_plan: true,
        evidence: [
          {
            kind: "command",
            path_or_command: "node workflow/scripts/validate-product-loop.mjs",
            summary: "Full product-loop fixture validated.",
          },
        ],
      },
    ],
  };
}

function browserValidation(targetRepo) {
  return {
    schema_version: "1.0.0",
    artifact_type: "browser-validation",
    status: "PASS",
    generated_at: generatedAt(),
    app_under_test: {
      path: targetRepo,
      base_url: "http://localhost:3000",
      contained_harness: false,
    },
    commands: [
      {
        command: "npm run lint -- page.tsx",
        status: "PASS",
        exit_code: 0,
      },
    ],
    routes: [
      {
        path: "/settings/preferences",
        status: "PASS",
        loaded: true,
      },
    ],
    viewports: [
      {
        name: "desktop",
        width: 1440,
        height: 900,
        scroll_width: 1440,
        horizontal_overflow: false,
        controls_usable: true,
      },
    ],
    actions: [
      {
        name: "verify copy",
        route: "/settings/preferences",
        method: "assertion",
        status: "PASS",
        expected: "Interface Click Sounds visible.",
        actual: "Interface Click Sounds visible.",
      },
    ],
    screenshots: [
      {
        path: "screenshots/preferences-desktop.png",
        route: "/settings/preferences",
        viewport: "desktop",
        status: "PASS",
        pixel_sample: {
          unique_colors: 128,
          nonblank: true,
        },
      },
    ],
    console: {
      app_origin_errors: 0,
      tool_artifact_errors: 0,
      entries: [],
    },
    warnings: [],
  };
}

function scorecard(evidenceDir) {
  return {
    schema_version: "1.0.0",
    artifact_type: "model-lane-scorecard",
    generated_at: generatedAt(),
    lane_id: "ui-copy-control-tweak",
    model_id: "gemma-fable5-q6",
    task_packet: path.join(evidenceDir, "task-packet.resolved.json"),
    evidence_dir: evidenceDir,
    status: "PASS",
    score: 90,
    metrics: {
      task_success: true,
      invented_paths: 0,
      ignored_instructions: 0,
      invalid_edits: 0,
      test_status: "PASS",
      evidence_status: "PASS",
      repair_loops: 0,
      token_input: 100,
      token_output: 20,
      elapsed_ms: 1000,
      teach_artifact_status: "PASS",
    },
    evidence: {
      task_packet: path.join(evidenceDir, "task-packet.resolved.json"),
      validation_commands: [
        {
          command: "test -s frontend/src/app/settings/preferences/page.tsx",
          status: "PASS",
          summary: "Focused validation passed.",
        },
      ],
      artifact_validation: {
        command: "node workflow/scripts/validate-evidence-artifacts.mjs evidence --require browser-validation,gate-completion",
        status: "PASS",
        summary: "Artifacts validated.",
      },
      changed_files: ["frontend/src/app/settings/preferences/page.tsx"],
      teach_artifact: "docs/teach/ui-copy-control-tweak.md",
    },
    verdict: {
      classification: "qualified",
      permission_effect: "keep_current",
      reason: "Product loop fixture passed.",
    },
  };
}

function writeEvidence(evidenceDir, targetRepo) {
  fs.mkdirSync(evidenceDir, { recursive: true });
  writeJson(path.join(evidenceDir, "task-packet.resolved.json"), taskPacket(targetRepo, evidenceDir));
  fs.writeFileSync(path.join(evidenceDir, "plan.md"), "# Plan\n\n1. Inspect the allowed UI file.\n2. Make the copy change.\n3. Validate and capture browser proof.\n");
  writeJson(path.join(evidenceDir, "model-scorecard.json"), scorecard(evidenceDir));
  writeJson(path.join(evidenceDir, "gate-completion.json"), gateCompletion(evidenceDir));
  writeJson(path.join(evidenceDir, "browser-validation.json"), browserValidation(targetRepo));
  fs.writeFileSync(path.join(evidenceDir, "code-review.md"), "# Code Review\n\nStatus: PASS\n\nNo blocking findings.\n");
  fs.writeFileSync(path.join(evidenceDir, "skill-candidate.md"), "# Skill Candidate\n\nA reusable skill can follow this Inputs, Steps, Validation, Rollback shape for small UI copy tweaks.\n");
}

function withFixture(fn) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-product-loop-"));
  try {
    const targetRepo = path.join(temp, "repo");
    const evidenceDir = path.join(temp, "evidence");
    initTargetRepo(targetRepo);
    writeEvidence(evidenceDir, targetRepo);
    return fn({ temp, targetRepo, evidenceDir });
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

withFixture(({ evidenceDir, targetRepo }) => {
  const result = run([evidenceDir, "--target-repo", targetRepo, "--json"]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "PASS");
  assert.deepEqual(report.checks.map((item) => item.status), Array(report.checks.length).fill("PASS"));
  assert.equal(report.checks.some((item) => item.id === "clean-target-repo"), true);
  assert.equal(report.checks.some((item) => item.id === "teach-artifact"), true);
  assert.equal(report.checks.some((item) => item.id === "skill-candidate"), true);
});

withFixture(({ evidenceDir, targetRepo }) => {
  fs.writeFileSync(path.join(targetRepo, "uncommitted.txt"), "dirty\n");
  const result = run([evidenceDir, "--target-repo", targetRepo, "--json"]);
  assert.equal(result.status, 1);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "FAIL");
  const cleanCheck = report.checks.find((item) => item.id === "clean-target-repo");
  assert.equal(cleanCheck.status, "FAIL");
  assert.match(cleanCheck.dirty, /uncommitted\.txt/);
});

withFixture(({ evidenceDir, targetRepo }) => {
  fs.writeFileSync(path.join(evidenceDir, "code-review.md"), "# Code Review\n\nStatus: FAIL\n\nBlocking findings remain.\n");
  const result = run([evidenceDir, "--target-repo", targetRepo, "--json"]);
  assert.equal(result.status, 1);
  const report = JSON.parse(result.stdout);
  assert.equal(report.status, "FAIL");
  const reviewCheck = report.checks.find((item) => item.id === "code-review");
  assert.equal(reviewCheck.status, "FAIL");
  assert.match(reviewCheck.summary, /Status: PASS|Verdict: PASS/);
});

process.stdout.write("PASS validate-product-loop tests\n");
