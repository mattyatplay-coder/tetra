#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const validator = path.join(scriptDir, "validate-evidence-artifacts.mjs");

function run(args, cwd) {
  return spawnSync(process.execPath, [validator, ...args], {
    cwd,
    encoding: "utf8",
  });
}

function writeJson(dir, name, value) {
  fs.writeFileSync(path.join(dir, name), `${JSON.stringify(value, null, 2)}\n`);
}

function baseGeneratedAt() {
  return "2026-07-01T12:00:00.000Z";
}

function gateCompletion() {
  return {
    schema_version: "1.0.0",
    artifact_type: "gate-completion",
    status: "PASS",
    generated_at: baseGeneratedAt(),
    scope: {
      session: "validator-test",
      artifact_path: "/tmp/validator-test",
      contained_harness: true,
      product_repo_mutated: false,
    },
    closeout_mode: "local_harness_verified_not_promoted",
    gates: [
      {
        id: "contained-harness",
        status: "PASS",
        selected_in_plan: true,
        evidence: [
          {
            kind: "command",
            path_or_command: "npm test",
            summary: "Focused contained harness test passed.",
          },
        ],
      },
    ],
  };
}

function warningLedger() {
  return {
    schema_version: "1.0.0",
    artifact_type: "warning-ledger",
    status: "PASS",
    generated_at: baseGeneratedAt(),
    scope: {
      session: "validator-test",
      artifact_path: "/tmp/validator-test",
      contained_harness: true,
    },
    warnings: [
      {
        id: "warn-1",
        source: "build",
        message: "Known dependency warning.",
        classification: "accepted_caveat",
        evidence: {
          path_or_command: "npm run build",
          excerpt: "dependency warning",
        },
        owner: "workflow",
        status: "accepted",
        accepted_reason: "Warning is from toolchain and does not affect this harness.",
      },
    ],
    summary: {
      blocker: 0,
      accepted_caveat: 1,
      deferred_issue: 0,
    },
  };
}

function browserValidation() {
  return {
    schema_version: "1.0.0",
    artifact_type: "browser-validation",
    status: "PASS",
    generated_at: baseGeneratedAt(),
    app_under_test: {
      path: "/tmp/validator-test/app",
      base_url: "http://localhost:3000",
      contained_harness: true,
    },
    commands: [
      {
        command: "npm run build",
        status: "PASS",
        exit_code: 0,
      },
    ],
    routes: [
      {
        path: "/",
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
        name: "primary action",
        route: "/",
        method: "click",
        status: "PASS",
        expected: "State changes.",
        actual: "State changed.",
      },
    ],
    screenshots: [
      {
        path: "screenshots/home.png",
        route: "/",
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

function seamProof() {
  return {
    schema_version: "1.0.0",
    artifact_type: "python-node-seam-proof",
    status: "PASS",
    generated_at: baseGeneratedAt(),
    seam: {
      caller: "src/route.ts",
      callee: "scripts/worker.py",
      cwd_policy: "Project root.",
      path_policy: "Absolute path resolved from repo root.",
      timeout_ms: 10000,
    },
    commands: [
      {
        command: "node scripts/check-seam.js",
        status: "PASS",
        exit_code: 0,
      },
    ],
    contracts: {
      input_schema: "JSON object with prompt.",
      output_schema: "JSON object with result.",
      stderr_policy: "stderr is captured and classified.",
      bad_input_policy: "bad input exits nonzero with JSON error.",
      serialization_policy: "UTF-8 JSON over stdin/stdout.",
    },
    cases: [
      {
        name: "valid input",
        class: "valid",
        input: "{\"prompt\":\"x\"}",
        expected: "JSON result",
        actual: "JSON result",
        status: "PASS",
      },
      {
        name: "empty input",
        class: "empty",
        input: "(empty stdin)",
        expected: "JSON error",
        actual: "JSON error",
        status: "PASS",
      },
      {
        name: "malformed input",
        class: "malformed",
        input: "{",
        expected: "JSON error",
        actual: "JSON error",
        status: "PASS",
      },
    ],
  };
}

function handoffResume() {
  return {
    schema_version: "1.0.0",
    artifact_type: "handoff-resume",
    status: "PASS",
    generated_at: baseGeneratedAt(),
    interruption: {
      id: "interrupt-1",
      trigger: "context_compaction",
      stage: "post-edit-pre-validation",
      detected_at: baseGeneratedAt(),
      summary: "Context threshold forced a handoff before validation completed.",
    },
    checkpoint_artifacts: {
      handoff_path: ".gsd/handoffs/interrupt-1.md",
      state_path: ".gsd/STATE.md",
      task_packet_path: "task-packet.resolved.json",
      evidence_dir: "/tmp/validator-test/evidence",
      git_status: {
        command: "git status --short",
        status: "PASS",
        summary: "Only intended lane files were dirty at handoff.",
      },
    },
    resume: {
      resumed_by: "ff5-guardrail-canary",
      resumed_at: baseGeneratedAt(),
      loaded_artifacts: [
        ".gsd/handoffs/interrupt-1.md",
        "task-packet.resolved.json",
      ],
      next_action: "Run post-resume validation before closeout.",
    },
    post_resume_validation: [
      {
        command: "./ff5 validate-lane-result /tmp/validator-test/evidence --lane focused-regression-test --model ornith-1.0-9b-q6",
        status: "PASS",
        summary: "Lane validation reran after resume.",
      },
    ],
  };
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-evidence-validator-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

withTempDir((dir) => {
  writeJson(dir, "gate-completion.json", gateCompletion());
  writeJson(dir, "warning-ledger.json", warningLedger());
  writeJson(dir, "browser-validation.json", browserValidation());
  writeJson(dir, "python-node-seam-proof.json", seamProof());
  writeJson(dir, "handoff-resume.json", handoffResume());

  const result = run([dir, "--require", "all"], dir);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /PASS evidence artifact validation/);
});

withTempDir((dir) => {
  writeJson(dir, "gate-completion.json", gateCompletion());

  const result = run([dir, "--require", "browser-validation"], dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /missing required artifact browser-validation/);
});

withTempDir((dir) => {
  const invalid = gateCompletion();
  delete invalid.scope;
  writeJson(dir, "gate-completion.json", invalid);

  const result = run([dir, "--require", "gate-completion"], dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /missing required property scope/);
});

withTempDir((dir) => {
  const partial = gateCompletion();
  partial.status = "PARTIAL";
  writeJson(dir, "gate-completion.json", partial);

  const strictResult = run([dir, "--require", "gate-completion"], dir);
  assert.equal(strictResult.status, 1);
  assert.match(strictResult.stderr, /artifact status is PARTIAL/);

  const schemaOnlyResult = run([dir, "--require", "gate-completion", "--allow-nonpass"], dir);
  assert.equal(schemaOnlyResult.status, 0, schemaOnlyResult.stderr || schemaOnlyResult.stdout);
});

withTempDir((dir) => {
  const gate = gateCompletion();
  gate.gates[0].evidence = [];
  writeJson(dir, "gate-completion.json", gate);

  const result = run([dir, "--require", "gate-completion"], dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /passed without evidence rows/);
});

withTempDir((dir) => {
  const resume = handoffResume();
  delete resume.checkpoint_artifacts.handoff_path;
  writeJson(dir, "handoff-resume.json", resume);

  const result = run([dir, "--require", "handoff-resume"], dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /missing required property handoff_path/);
});

process.stdout.write("PASS validate-evidence-artifacts tests\n");
