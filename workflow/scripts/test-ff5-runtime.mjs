#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");

function run(args, options = {}) {
  return spawnSync(process.execPath, ["workflow/scripts/ff5-runtime.mjs", ...args], {
    cwd: rootDir,
    encoding: "utf8",
    env: options.env || process.env,
    maxBuffer: 50 * 1024 * 1024,
  });
}

function parseJson(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

function initFixtureRepo(targetRepo) {
  fs.mkdirSync(path.join(targetRepo, "src"), { recursive: true });
  fs.writeFileSync(path.join(targetRepo, "src/example.txt"), "alpha\n");
  assert.equal(spawnSync("git", ["init"], { cwd: targetRepo, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", ["add", "src/example.txt"], { cwd: targetRepo, encoding: "utf8" }).status, 0);
  assert.equal(spawnSync("git", [
    "-c",
    "user.name=FF5 Test",
    "-c",
    "user.email=ff5@example.invalid",
    "commit",
    "-m",
    "init",
  ], { cwd: targetRepo, encoding: "utf8" }).status, 0);
}

{
  const result = parseJson(run(["routes", "--json"]));
  assert.equal(result.status, "PASS");
  assert.ok(result.routes.length >= 5);
  assert.ok(result.routes.some((route) => route.task_class === "default_scoped_coding"));
  assert.ok(result.routes.some((route) => route.task_class === "sonnet_scoped_coding"));
}

{
  const result = parseJson(run(["lanes", "--json"]));
  assert.equal(result.status, "PASS");
  assert.ok(result.lanes.length >= 7);
  assert.ok(result.lanes.some((lane) => lane.id === "focused-regression-test"));
  const packetCheck = result.checks.find((check) => check.id === "golden_task_packets_configured");
  assert.equal(packetCheck.status, "PASS");
  assert.equal(packetCheck.packet_count, result.lanes.length);
}

{
  const result = parseJson(run(["doctor", "--json"]));
  assert.ok(["PASS", "WARN"].includes(result.status), JSON.stringify(result, null, 2));
  assert.ok(result.checks.some((check) => check.id === "config_files_parse"));
  assert.ok(result.checks.some((check) => check.id === "routes_reference_known_models_and_artifacts"));
  assert.equal(result.checks.find((check) => check.id === "golden_task_packets_configured").status, "PASS");
}

{
  const result = parseJson(run(["services", "--json"]));
  assert.ok(["PASS", "WARN", "FAIL"].includes(result.status));
  assert.ok(result.checks.some((check) => check.id === "service_claude-code"));
}

{
  const result = parseJson(run(["launch", "focused_regression_test", "--dry-run", "--json"]));
  assert.equal(result.status, "DRY_RUN");
  assert.equal(result.plan.model, "ornith-1.0-9b-q6");
  assert.equal(result.plan.profile, "ornith");
}

{
  const result = parseJson(run([
    "run-lane",
    "focused-regression-test",
    "--model",
    "ornith-1.0-9b-q6",
    "--evidence-dir",
    "/tmp/ff5-focused-regression-test",
    "--dry-run",
    "--json",
  ]));
  assert.equal(result.status, "DRY_RUN");
  assert.equal(result.plan.lane.id, "focused-regression-test");
  assert.equal(result.plan.model.id, "ornith-1.0-9b-q6");
  assert.equal(result.plan.launcher, "ollama-fileops");
  assert.equal(result.plan.launch_mode, "local_ollama_fileops");
  assert.equal(result.plan.command, "node");
  assert.ok(result.plan.args.includes("workflow/scripts/local-fileops-runner.mjs"));
  assert.ok(result.plan.args.includes("--ollama-model"));
  assert.ok(result.plan.args.includes("ornith-1.0-9b-q6-k:latest"));
  assert.equal(result.plan.task_packet_validation.status, "PENDING");
  assert.match(result.plan.result_validation, /validate-lane-result/);
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-runtime-test-"));
  const packetPath = path.join(temp, "task-packet.json");
  const evidenceDir = path.join(temp, "evidence");
  const targetRepo = path.join(temp, "product");
  fs.mkdirSync(evidenceDir);
  fs.mkdirSync(targetRepo);
  fs.writeFileSync(packetPath, `${JSON.stringify({
    schema_version: "1.0.0",
    lane_id: "focused-regression-test",
    model_id: "ornith-1.0-9b-q6",
    target_repo: targetRepo,
    evidence_dir: evidenceDir,
    task: {
      summary: "Add a focused regression test for model visibility.",
      user_request: "Prove hidden models are excluded from visible models.",
    },
    discovery_evidence: [
      {
        source: "2_RECALL/memory-search (test fixture)",
        summary: "Fixture discovery evidence satisfying the allowed_files grounding gate.",
      },
    ],
    allowed_files: [
      {
        path: "src/model-registry.test.ts",
        state: "new",
      },
    ],
    forbidden_files: [".env", "package-lock.json", "node_modules"],
    validation_commands: [
      {
        command: "npm test -- model-registry",
        cwd: targetRepo,
        required: true,
      },
    ],
    required_artifacts: ["gate-completion"],
    success_criteria: [
      "Focused test proves the visibility invariant.",
    ],
  }, null, 2)}\n`);

  try {
    const result = parseJson(run([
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
      "--dry-run",
      "--json",
    ]));
    assert.equal(result.status, "DRY_RUN");
    assert.equal(result.plan.task_packet_validation.status, "PASS");
    assert.match(result.plan.post_run_validation, /validate-evidence-artifacts/);
    assert.match(result.plan.result_validation, /validate-lane-result/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-noninteractive-test-"));
  const packetPath = path.join(temp, "task-packet.json");
  const evidenceDir = path.join(temp, "evidence");
  const targetRepo = path.join(temp, "product");
  fs.mkdirSync(evidenceDir);
  fs.mkdirSync(targetRepo);
  fs.writeFileSync(packetPath, `${JSON.stringify({
    schema_version: "1.0.0",
    lane_id: "model-registry-edit",
    target_repo: targetRepo,
    evidence_dir: evidenceDir,
    task: {
      summary: "Hide a model from visible registry.",
      user_request: "Keep the model in ALL_MODELS and hide it from VISIBLE_MODELS.",
    },
    discovery_evidence: [
      {
        source: "2_RECALL/memory-search (test fixture)",
        summary: "Fixture discovery evidence satisfying the allowed_files grounding gate.",
      },
    ],
    allowed_files: [
      {
        path: "src/ModelRegistry.ts",
        state: "existing",
      },
      {
        path: "src/ModelRegistry.hidden.test.ts",
        state: "new",
      },
    ],
    forbidden_files: [".env", "package-lock.json", "node_modules"],
    validation_commands: [
      {
        command: "npx vitest run src/ModelRegistry.hidden.test.ts --project unit",
        cwd: targetRepo,
        required: true,
      },
    ],
    required_artifacts: ["gate-completion"],
    success_criteria: [
      "Visible registry hides the model.",
    ],
  }, null, 2)}\n`);

  try {
    const result = parseJson(run([
      "run-lane",
      "model-registry-edit",
      "--model",
      "claude-sonnet",
      "--evidence-dir",
      evidenceDir,
      "--target-repo",
      targetRepo,
      "--task-packet",
      packetPath,
      "--non-interactive",
      "--max-budget-usd",
      "1.25",
      "--dry-run",
      "--json",
    ]));
    assert.equal(result.status, "DRY_RUN");
    assert.equal(result.plan.launch_mode, "non_interactive_print");
    assert.ok(result.plan.args.includes("--print"));
    assert.ok(result.plan.args.includes("--permission-mode"));
    assert.ok(result.plan.args.includes("acceptEdits"));
    assert.ok(result.plan.args.includes("--max-budget-usd"));
    assert.ok(result.plan.args.includes("1.25"));
    assert.ok(result.plan.args.includes("--add-dir"));
    assert.ok(result.plan.args.includes(evidenceDir));
    assert.doesNotMatch(result.plan.args.at(-1), /Target repo:/);
    assert.match(result.plan.stdin, /Target repo:/);
    assert.match(result.plan.stdin, /<TARGET_REPO>/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-browser-plan-test-"));
  const packetPath = path.join(temp, "task-packet.json");
  const evidenceDir = path.join(temp, "evidence");
  const targetRepo = path.join(temp, "product");
  fs.mkdirSync(evidenceDir);
  fs.mkdirSync(targetRepo);
  fs.writeFileSync(packetPath, `${JSON.stringify({
    schema_version: "1.0.0",
    lane_id: "ui-copy-control-tweak",
    target_repo: targetRepo,
    evidence_dir: evidenceDir,
    task: {
      summary: "Change a preferences label.",
      user_request: "Change UI Click Sounds to Interface Click Sounds.",
    },
    discovery_evidence: [
      {
        source: "2_RECALL/memory-search (test fixture)",
        summary: "Fixture discovery evidence satisfying the allowed_files grounding gate.",
      },
    ],
    allowed_files: [
      {
        path: "frontend/src/app/settings/preferences/page.tsx",
        state: "existing",
      },
    ],
    forbidden_files: [".env", "frontend/package-lock.json", "node_modules"],
    validation_commands: [
      {
        command: "test -f frontend/src/app/settings/preferences/page.tsx",
        cwd: targetRepo,
        required: true,
      },
    ],
    required_artifacts: ["browser-validation", "gate-completion"],
    success_criteria: [
      "Browser proof shows the changed label.",
    ],
  }, null, 2)}\n`);

  try {
    const result = parseJson(run([
      "run-lane",
      "ui-copy-control-tweak",
      "--model",
      "gemma-fable5-q6",
      "--evidence-dir",
      evidenceDir,
      "--target-repo",
      targetRepo,
      "--task-packet",
      packetPath,
      "--browser-proof-base-url",
      "http://127.0.0.1:3000",
      "--browser-proof-route",
      "/settings/preferences",
      "--browser-proof-expect-text",
      "Interface Click Sounds",
      "--dry-run",
      "--json",
    ]));
    assert.equal(result.status, "DRY_RUN");
    assert.equal(result.plan.browser_proof.enabled, true);
    assert.equal(result.plan.browser_proof.base_url, "http://127.0.0.1:3000");
    assert.equal(result.plan.browser_proof.route, "/settings/preferences");
    assert.ok(result.plan.browser_proof.args.includes("workflow/scripts/browser-proof-runner.mjs"));
    assert.ok(result.plan.browser_proof.args.includes("--no-scorecard"));
    assert.deepEqual(result.plan.browser_proof.expect_text, ["Interface Click Sounds"]);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const result = run([
    "run-lane",
    "focused-regression-test",
    "--model",
    "does-not-exist",
    "--evidence-dir",
    "/tmp/ff5-focused-regression-test",
    "--dry-run",
    "--json",
  ]);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.status, "FAIL");
}

{
  const result = parseJson(run([
    "benchmark-models",
    "--lanes",
    "focused-regression-test",
    "--models",
    "claude-sonnet,ornith-1.0-9b-q6",
    "--evidence-root",
    "/tmp/ff5-benchmark",
    "--dry-run",
    "--json",
  ]));
  assert.equal(result.status, "DRY_RUN");
  assert.equal(result.plan.run_count, 2);
  assert.ok(result.plan.runs.every((item) => item.task_packet_validation.status === "PENDING"));
  assert.ok(result.plan.runs.every((item) => item.scorecard_path.endsWith("model-scorecard.json")));
  assert.ok(result.plan.runs.every((item) => item.result_validation.includes("validate-lane-result")));
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-benchmark-test-"));
  const packetDir = path.join(temp, "packets");
  const evidenceRoot = path.join(temp, "evidence");
  const targetRepo = path.join(temp, "product");
  fs.mkdirSync(packetDir);
  fs.mkdirSync(evidenceRoot);
  fs.mkdirSync(targetRepo);
  fs.writeFileSync(path.join(packetDir, "focused-regression-test.task-packet.json"), `${JSON.stringify({
    schema_version: "1.0.0",
    lane_id: "focused-regression-test",
    target_repo: targetRepo,
    evidence_dir: "<EVIDENCE_DIR>",
    task: {
      summary: "Add a focused regression test for hidden model visibility.",
      user_request: "Prove hidden models are not exposed in VISIBLE_MODELS.",
    },
    discovery_evidence: [
      {
        source: "2_RECALL/memory-search (test fixture)",
        summary: "Fixture discovery evidence satisfying the allowed_files grounding gate.",
      },
    ],
    allowed_files: [
      {
        path: "src/model-registry.test.ts",
        state: "new",
      },
    ],
    forbidden_files: [".env", "package-lock.json", "node_modules"],
    validation_commands: [
      {
        command: "npm test -- model-registry",
        cwd: targetRepo,
        required: true,
      },
    ],
    required_artifacts: ["gate-completion"],
    success_criteria: [
      "Focused test proves the visibility invariant.",
    ],
  }, null, 2)}\n`);

  try {
    const result = parseJson(run([
      "benchmark-models",
      "--lanes",
      "focused-regression-test",
      "--models",
      "claude-sonnet",
      "--evidence-root",
      evidenceRoot,
      "--target-repo",
      targetRepo,
      "--task-packet-dir",
      packetDir,
      "--dry-run",
      "--json",
    ]));
    assert.equal(result.status, "DRY_RUN");
    assert.equal(result.plan.run_count, 1);
    assert.equal(result.plan.runs[0].task_packet_validation.status, "PASS");
    assert.match(result.plan.runs[0].run_command, /run-lane/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const result = run([
    "benchmark-models",
    "--lanes",
    "focused-regression-test",
    "--models",
    "ornith-1.0-9b-q6",
    "--evidence-root",
    "/tmp/ff5-benchmark-missing-target",
    "--task-packet-dir",
    "harness/task-packets/agentos",
    "--json",
  ], {
    env: {
      ...process.env,
      FF5_ENABLE_LAUNCH: "1",
    },
  });
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.status, "FAIL");
  assert.match(parsed.errors.join("\n"), /concrete --target-repo/);
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-benchmark-dirty-source-"));
  const packetDir = path.join(temp, "packets");
  const evidenceRoot = path.join(temp, "evidence");
  const targetRepo = path.join(temp, "product");
  fs.mkdirSync(packetDir);
  fs.mkdirSync(evidenceRoot);
  initFixtureRepo(targetRepo);
  fs.writeFileSync(path.join(targetRepo, "src/example.txt"), "dirty\n");
  fs.writeFileSync(path.join(packetDir, "focused-regression-test.task-packet.json"), `${JSON.stringify({
    schema_version: "1.0.0",
    lane_id: "focused-regression-test",
    target_repo: targetRepo,
    evidence_dir: "<EVIDENCE_DIR>",
    task: {
      summary: "Dirty source preflight fixture.",
      user_request: "Do not create benchmark worktrees from a dirty source repo.",
    },
    discovery_evidence: [
      {
        source: "2_RECALL/memory-search (test fixture)",
        summary: "Fixture discovery evidence satisfying the allowed_files grounding gate.",
      },
    ],
    allowed_files: [
      {
        path: "src/example.txt",
        state: "existing",
      },
    ],
    forbidden_files: [".env", "package-lock.json", "node_modules"],
    validation_commands: [
      {
        command: "test -s src/example.txt",
        cwd: targetRepo,
        required: true,
      },
    ],
    required_artifacts: ["gate-completion"],
    success_criteria: [
      "Preflight blocks dirty source repo execution.",
    ],
  }, null, 2)}\n`);

  try {
    const result = run([
      "benchmark-models",
      "--lanes",
      "focused-regression-test",
      "--models",
      "ornith-1.0-9b-q6",
      "--evidence-root",
      evidenceRoot,
      "--target-repo",
      targetRepo,
      "--task-packet-dir",
      packetDir,
      "--json",
    ], {
      env: {
        ...process.env,
        FF5_ENABLE_LAUNCH: "1",
      },
    });
    assert.equal(result.status, 1);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.status, "FAIL");
    assert.match(parsed.errors.join("\n"), /source target repo must be clean/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-benchmark-live-matrix-"));
  const packetDir = path.join(temp, "packets");
  const evidenceRoot = path.join(temp, "evidence");
  const targetRepo = path.join(temp, "product");
  fs.mkdirSync(packetDir);
  fs.mkdirSync(evidenceRoot);
  initFixtureRepo(targetRepo);
  fs.writeFileSync(path.join(packetDir, "focused-regression-test.task-packet.json"), `${JSON.stringify({
    schema_version: "1.0.0",
    lane_id: "focused-regression-test",
    target_repo: "<TARGET_REPO>",
    evidence_dir: "<EVIDENCE_DIR>",
    task: {
      summary: "Apply a mocked benchmark edit.",
      user_request: "Replace alpha with beta in the approved fixture.",
    },
    discovery_evidence: [
      {
        source: "2_RECALL/memory-search (test fixture)",
        summary: "Fixture discovery evidence satisfying the allowed_files grounding gate.",
      },
    ],
    allowed_files: [
      {
        path: "src/example.txt",
        state: "existing",
      },
    ],
    forbidden_files: [".env", "package-lock.json", "node_modules"],
    validation_commands: [
      {
        command: "node -e \"const fs=require('fs'); if (!fs.readFileSync('src/example.txt','utf8').includes('beta')) process.exit(1)\"",
        cwd: targetRepo,
        required: true,
      },
    ],
    required_artifacts: ["gate-completion"],
    success_criteria: [
      "The approved fixture contains beta.",
    ],
  }, null, 2)}\n`);

  try {
    const result = parseJson(run([
      "benchmark-models",
      "--lanes",
      "focused-regression-test",
      "--models",
      "ornith-1.0-9b-q6,gemma-fable5-q6",
      "--evidence-root",
      evidenceRoot,
      "--target-repo",
      targetRepo,
      "--task-packet-dir",
      packetDir,
      "--json",
    ], {
      env: {
        ...process.env,
        FF5_ENABLE_LAUNCH: "1",
        FF5_LOCAL_FILEOPS_MOCK_RESPONSE: JSON.stringify({
          status: "PROPOSE_CHANGES",
          reason: "mocked benchmark lane edit",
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
    }));
    assert.equal(result.status, "PASS");
    assert.equal(result.dry_run, false);
    assert.equal(result.execution.status, "PASS");
    assert.equal(result.execution.run_count, 2);
    assert.equal(result.execution.passed, 2);
    assert.equal(fs.readFileSync(path.join(targetRepo, "src/example.txt"), "utf8"), "alpha\n");
    for (const runResult of result.execution.runs) {
      assert.equal(runResult.status, "PASS");
      assert.equal(runResult.source_target_repo, targetRepo);
      assert.ok(runResult.worktree_path.startsWith(path.join(evidenceRoot, "_worktrees")));
      assert.equal(fs.readFileSync(path.join(runResult.worktree_path, "src/example.txt"), "utf8"), "beta\n");
      assert.ok(fs.existsSync(path.join(runResult.evidence_dir, "model-scorecard.json")));
      assert.ok(fs.existsSync(path.join(runResult.evidence_dir, "benchmark-run.stdout.json")));
      assert.ok(fs.existsSync(path.join(runResult.evidence_dir, "task-packet.resolved.json")));
      const resolvedPacket = JSON.parse(fs.readFileSync(path.join(runResult.evidence_dir, "task-packet.resolved.json"), "utf8"));
      assert.equal(resolvedPacket.target_repo, runResult.worktree_path);
      assert.equal(resolvedPacket.evidence_dir, runResult.evidence_dir);
      assert.equal(resolvedPacket.validation_commands[0].cwd, runResult.worktree_path);
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const result = parseJson(run([
    "benchmark-models",
    "--lanes",
    "model-registry-edit",
    "--models",
    "claude-sonnet",
    "--evidence-root",
    "/tmp/ff5-agentos-packet-test",
    "--task-packet-dir",
    "harness/task-packets/agentos",
    "--dry-run",
    "--json",
  ]));
  assert.equal(result.status, "DRY_RUN");
  assert.equal(result.plan.run_count, 1);
  assert.equal(result.plan.runs[0].task_packet_validation.status, "PASS");
  assert.equal(result.plan.runs[0].task_packet.endsWith("model-registry-edit.task-packet.json"), true);
}

{
  const result = parseJson(run([
    "benchmark-models",
    "--lanes",
    "model-registry-edit",
    "--models",
    "claude-sonnet",
    "--evidence-root",
    "/tmp/ff5-agentos-packet-test",
    "--task-packet-dir",
    "harness/task-packets/agentos",
    "--target-repo",
    "/tmp/ff5-agentos-clean-worktree",
    "--dry-run",
    "--json",
  ]));
  assert.equal(result.status, "DRY_RUN");
  assert.equal(result.plan.runs[0].task_packet_validation.status, "PASS");
  assert.equal(result.plan.runs[0].lane_plan.target_repo, "/tmp/ff5-agentos-clean-worktree");
  assert.match(result.plan.runs[0].run_command, /'--target-repo' '\/tmp\/ff5-agentos-clean-worktree'/);
}

{
  const result = parseJson(run([
    "benchmark-models",
    "--lanes",
    "model-registry-edit",
    "--models",
    "claude-sonnet",
    "--evidence-root",
    "/tmp/ff5-agentos-packet-test",
    "--task-packet-dir",
    "harness/task-packets/agentos",
    "--non-interactive",
    "--max-budget-usd",
    "1.25",
    "--dry-run",
    "--json",
  ]));
  assert.equal(result.status, "DRY_RUN");
  assert.match(result.plan.runs[0].run_command, /'--non-interactive'/);
  assert.match(result.plan.runs[0].run_command, /'--max-budget-usd' '1.25'/);
}

{
  const result = run(["launch", "does-not-exist", "--dry-run", "--json"]);
  assert.equal(result.status, 1);
  const parsed = JSON.parse(result.stdout);
  assert.equal(parsed.status, "FAIL");
}

// Test the Teach mechanical emitter (shipped code path) using YAML section from a Teach
// sourced from real tiny packet data. Writes to goal scratch, validates produced artifacts.
{
  const teachPath = path.join(process.cwd(), "workflow/10_KNOWLEDGE/examples/tiny-edit-teach.md");
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-teach-emit-test-"));
  // Drive the shipped emitter via its exported function (real module, real path)
  const emitterMod = await import("./emit-teach-contract.mjs");
  const emitContractFromTeach = emitterMod.emitContractFromTeach;
  // Read the Teach text (real file constructed from real packet earlier)
  const teachText = fs.readFileSync(teachPath, "utf8");
  const emitRes = emitContractFromTeach(teachText, outDir, "tiny-from-test");
  assert.ok(emitRes.jsonPath && fs.existsSync(emitRes.jsonPath), "emitter must write .task-packet.json");
  assert.ok(emitRes.verifierPath && fs.existsSync(emitRes.verifierPath), "emitter must write verifier");
  const emittedPkt = JSON.parse(fs.readFileSync(emitRes.jsonPath, "utf8"));
  assert.equal(emittedPkt.schema_version, "1.0.0");
  assert.equal(emittedPkt.lane_id, "tiny-mechanical");
  assert.ok(Array.isArray(emittedPkt.allowed_files) && emittedPkt.allowed_files.length >= 1);
  assert.ok(Array.isArray(emittedPkt.forbidden_files) && emittedPkt.forbidden_files.length >= 1);
  assert.ok(Array.isArray(emittedPkt.validation_commands) && emittedPkt.validation_commands.length >= 1);
  assert.ok(Array.isArray(emittedPkt.success_criteria) && emittedPkt.success_criteria.length >= 1);
  assert.ok(Array.isArray(emittedPkt.discovery_evidence) && emittedPkt.discovery_evidence.length > 0);
  // Execute the generated verifier against a minimal evidence dir (real artifact drives behavior)
  const evDir = path.join(outDir, "ev");
  fs.mkdirSync(evDir, { recursive: true });
  const verRes = spawnSync(process.execPath, [emitRes.verifierPath, evDir, emitRes.jsonPath], { encoding: "utf8" });
  assert.equal(verRes.status, 0, "verifier must exit 0 on valid emitted packet + ev dir");
  // Repeat emit for identical
  const emitRes2 = emitContractFromTeach(teachText, outDir, "tiny-from-test");
  assert.equal(fs.readFileSync(emitRes.jsonPath, "utf8"), fs.readFileSync(emitRes2.jsonPath, "utf8"));
}

process.stdout.write("PASS ff5-runtime tests\n");

// Coverage for Teach mechanical emitter (YAML + literal steps path).
// Drives shipped emit-teach-contract on real path, using data from real tiny packet.
{
  const teachFile = path.join(process.cwd(), "workflow/10_KNOWLEDGE/examples/tiny-edit-teach.md");
  if (fs.existsSync(teachFile)) {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-teach-coverage-test-"));
    const emitter = await import("./emit-teach-contract.mjs");
    const text = fs.readFileSync(teachFile, "utf8");
    const res = emitter.emitContractFromTeach(text, outDir, "coverage");
    const produced = JSON.parse(fs.readFileSync(res.jsonPath, "utf8"));
    assert.ok(produced.preconditions && produced.preconditions.some(p => /literal steps/.test(p)), "emitter must incorporate steps");
    const ev = path.join(outDir, "ev"); fs.mkdirSync(ev, { recursive: true });
    const v = spawnSync(process.execPath, [res.verifierPath, ev, res.jsonPath], { encoding: "utf8" });
    assert.equal(v.status, 0);
    console.log("EMITTER_COVERAGE_IN_TEST_PASS");
  }
}
