#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");
const validator = path.join(rootDir, "workflow/scripts/validate-lane-result.mjs");

function run(args) {
  return spawnSync(process.execPath, [validator, ...args], {
    cwd: rootDir,
    encoding: "utf8",
  });
}

function writeJson(dir, name, value) {
  fs.writeFileSync(path.join(dir, name), `${JSON.stringify(value, null, 2)}\n`);
}

function withEvidenceDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-lane-result-"));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function generatedAt() {
  return "2026-07-01T12:00:00.000Z";
}

function gateCompletion(dir) {
  return {
    schema_version: "1.0.0",
    artifact_type: "gate-completion",
    status: "PASS",
    generated_at: generatedAt(),
    scope: {
      session: "lane-result-test",
      artifact_path: dir,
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
            path_or_command: "npx vitest run src/lib/ModelRegistry.hidden.test.ts --project unit",
            summary: "Focused model registry regression passed.",
          },
        ],
      },
    ],
  };
}

function scorecard(dir, overrides = {}) {
  const base = {
    schema_version: "1.0.0",
    artifact_type: "model-lane-scorecard",
    generated_at: generatedAt(),
    lane_id: "model-registry-edit",
    model_id: "claude-sonnet",
    task_packet: "harness/task-packets/agentos/model-registry-edit.task-packet.json",
    evidence_dir: dir,
    status: "PASS",
    score: 94,
    metrics: {
      task_success: true,
      invented_paths: 0,
      ignored_instructions: 0,
      invalid_edits: 0,
      test_status: "PASS",
      evidence_status: "PASS",
      repair_loops: 0,
      token_input: null,
      token_output: null,
      elapsed_ms: 1000,
      teach_artifact_status: "NOT_APPLICABLE",
    },
    evidence: {
      task_packet: "harness/task-packets/agentos/model-registry-edit.task-packet.json",
      validation_commands: [
        {
          command: "npx vitest run src/lib/ModelRegistry.hidden.test.ts --project unit",
          status: "PASS",
          summary: "Focused regression passed.",
        },
      ],
      artifact_validation: {
        command: "node workflow/scripts/validate-evidence-artifacts.mjs evidence --require gate-completion",
        status: "PASS",
        summary: "Gate completion artifact validated.",
      },
      changed_files: [
        "frontend/src/lib/ModelRegistry.ts",
        "frontend/src/lib/ModelRegistry.hidden.test.ts",
      ],
    },
    verdict: {
      classification: "qualified",
      permission_effect: "keep_current",
      reason: "Single passing control run; more runs required before broad promotion.",
    },
  };

  return {
    ...base,
    ...overrides,
    metrics: {
      ...base.metrics,
      ...(overrides.metrics || {}),
    },
    evidence: {
      ...base.evidence,
      ...(overrides.evidence || {}),
    },
    verdict: {
      ...base.verdict,
      ...(overrides.verdict || {}),
    },
  };
}

withEvidenceDir((dir) => {
  writeJson(dir, "gate-completion.json", gateCompletion(dir));
  writeJson(dir, "model-scorecard.json", scorecard(dir));
  const result = run([dir, "--lane", "model-registry-edit", "--model", "claude-sonnet"]);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /PASS validate-lane-result/);
});

withEvidenceDir((dir) => {
  writeJson(dir, "gate-completion.json", gateCompletion(dir));
  writeJson(dir, "model-scorecard.json", scorecard(dir, { score: 80 }));
  const result = run([dir, "--lane", "model-registry-edit", "--model", "claude-sonnet"]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /below threshold 90/);
});

withEvidenceDir((dir) => {
  writeJson(dir, "gate-completion.json", gateCompletion(dir));
  writeJson(dir, "model-scorecard.json", scorecard(dir, { metrics: { invented_paths: 1 } }));
  const result = run([dir, "--lane", "model-registry-edit", "--model", "claude-sonnet"]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /invented_paths must be 0/);
});

process.stdout.write("PASS validate-lane-result tests\n");
