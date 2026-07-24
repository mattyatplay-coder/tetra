#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");

function runRunner({ packetPath, targetRepo, evidenceDir, mockResponse, repairMockResponse }) {
  const env = {
    ...process.env,
    FF5_LOCAL_FILEOPS_MOCK_RESPONSE: typeof mockResponse === "string" ? mockResponse : JSON.stringify(mockResponse),
  };
  if (repairMockResponse !== undefined) {
    env.FF5_LOCAL_FILEOPS_REPAIR_MOCK_RESPONSE = typeof repairMockResponse === "string"
      ? repairMockResponse
      : JSON.stringify(repairMockResponse);
  }
  return spawnSync(process.execPath, [
    "workflow/scripts/local-fileops-runner.mjs",
    "--model-id",
    "ornith-1.0-9b-q6",
    "--ollama-model",
    "ornith-1.0-9b-q6-k:latest",
    "--lane",
    "focused-regression-test",
    "--task-packet",
    packetPath,
    "--target-repo",
    targetRepo,
    "--evidence-dir",
    evidenceDir,
  ], {
    cwd: rootDir,
    encoding: "utf8",
    env,
  });
}

function makePacket({ targetRepo, evidenceDir, allowedFiles, withGrounding = true }) {
  const pkt = {
    schema_version: "1.0.0",
    lane_id: "focused-regression-test",
    target_repo: targetRepo,
    evidence_dir: evidenceDir,
    task: {
      summary: "Change one fixture line.",
      user_request: "Replace alpha with beta in the approved fixture.",
    },
    allowed_files: allowedFiles,
    forbidden_files: [".env", "src/forbidden.txt", "package-lock.json"],
    validation_commands: [
      {
        command: "rg -n beta src/example.txt",
        cwd: targetRepo,
        required: true,
      },
    ],
    required_artifacts: ["gate-completion"],
    success_criteria: [
      "The approved fixture contains beta.",
    ],
  };
  if (withGrounding) {
    pkt.discovery_evidence = [
      { source: "test fixture setup + memory-search", summary: "Approved fixture file identified for edit." }
    ];
  }
  return pkt;
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-local-fileops-pass-"));
  const targetRepo = path.join(temp, "repo");
  const evidenceDir = path.join(temp, "evidence");
  fs.mkdirSync(path.join(targetRepo, "src"), { recursive: true });
  fs.mkdirSync(evidenceDir);
  fs.writeFileSync(path.join(targetRepo, "src/example.txt"), "alpha\n");
  const packetPath = path.join(temp, "task-packet.json");
  fs.writeFileSync(packetPath, `${JSON.stringify(makePacket({
    targetRepo,
    evidenceDir,
    allowedFiles: [
      {
        path: "src/example.txt",
        state: "existing",
      },
    ],
    withGrounding: true,
  }), null, 2)}\n`);

  try {
    const result = runRunner({
      packetPath,
      targetRepo,
      evidenceDir,
      mockResponse: {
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
      },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(fs.readFileSync(path.join(targetRepo, "src/example.txt"), "utf8"), "beta\n");
    const report = JSON.parse(fs.readFileSync(path.join(evidenceDir, "local-runner-result.json"), "utf8"));
    assert.equal(report.status, "PASS");
    assert.equal(report.operations[0].path, "src/example.txt");
    assert.ok(fs.existsSync(path.join(evidenceDir, "local-fileops-dry-run.json")));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-local-fileops-reject-"));
  const targetRepo = path.join(temp, "repo");
  const evidenceDir = path.join(temp, "evidence");
  fs.mkdirSync(path.join(targetRepo, "src"), { recursive: true });
  fs.mkdirSync(evidenceDir);
  fs.writeFileSync(path.join(targetRepo, "src/example.txt"), "alpha\n");
  fs.writeFileSync(path.join(targetRepo, "src/forbidden.txt"), "do not touch\n");
  const packetPath = path.join(temp, "task-packet.json");
  fs.writeFileSync(packetPath, `${JSON.stringify(makePacket({
    targetRepo,
    evidenceDir,
    allowedFiles: [
      {
        path: "src/example.txt",
        state: "existing",
      },
    ],
    withGrounding: true,
  }), null, 2)}\n`);

  try {
    const result = runRunner({
      packetPath,
      targetRepo,
      evidenceDir,
      mockResponse: {
        status: "PROPOSE_CHANGES",
        reason: "attempt out-of-scope edit",
        operations: [
          {
            op: "replace_exact",
            path: "src/forbidden.txt",
            old: "do not touch\n",
            new: "changed\n",
          },
        ],
      },
    });
    assert.equal(result.status, 2);
    assert.equal(fs.readFileSync(path.join(targetRepo, "src/forbidden.txt"), "utf8"), "do not touch\n");
    const report = JSON.parse(fs.readFileSync(path.join(evidenceDir, "local-runner-blocked.json"), "utf8"));
    assert.equal(report.status, "BLOCKED");
    assert.match(report.reason, /not allowed/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-local-fileops-write-alias-"));
  const targetRepo = path.join(temp, "repo");
  const evidenceDir = path.join(temp, "evidence");
  fs.mkdirSync(path.join(targetRepo, "src"), { recursive: true });
  fs.mkdirSync(evidenceDir);
  const packetPath = path.join(temp, "task-packet.json");
  fs.writeFileSync(packetPath, `${JSON.stringify(makePacket({
    targetRepo,
    evidenceDir,
    allowedFiles: [
      {
        path: "src/new-file.txt",
        state: "new",
      },
    ],
  }), null, 2)}\n`);

  try {
    const result = runRunner({
      packetPath,
      targetRepo,
      evidenceDir,
      mockResponse: {
        status: "PROPOSE_CHANGES",
        reason: "write approved new file",
        operations: [
          {
            op: "write_file",
            path: "src/new-file.txt",
            new: "beta\n",
          },
        ],
      },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(fs.readFileSync(path.join(targetRepo, "src/new-file.txt"), "utf8"), "beta\n");
    const dryRun = JSON.parse(fs.readFileSync(path.join(evidenceDir, "local-fileops-dry-run.json"), "utf8"));
    assert.equal(dryRun.operations[0].normalized_from, "new");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-local-fileops-repair-"));
  const targetRepo = path.join(temp, "repo");
  const evidenceDir = path.join(temp, "evidence");
  fs.mkdirSync(path.join(targetRepo, "src"), { recursive: true });
  fs.mkdirSync(evidenceDir);
  fs.writeFileSync(path.join(targetRepo, "src/example.txt"), "alpha\n");
  const packetPath = path.join(temp, "task-packet.json");
  fs.writeFileSync(packetPath, `${JSON.stringify(makePacket({
    targetRepo,
    evidenceDir,
    allowedFiles: [
      {
        path: "src/example.txt",
        state: "existing",
      },
    ],
    withGrounding: true,
  }), null, 2)}\n`);

  try {
    const result = runRunner({
      packetPath,
      targetRepo,
      evidenceDir,
      mockResponse: "{\"status\":\"PROPOSE_CHANGES\",\"reason\":\"truncated\",\"operations\":[{\"op\":\"replace_exact\",\"path\":\"src/example.txt\",\"old\":\"alpha\\n\",\"new\":\"beta\\n\"}",
      repairMockResponse: {
        status: "PROPOSE_CHANGES",
        reason: "repaired valid JSON",
        operations: [
          {
            op: "replace_exact",
            path: "src/example.txt",
            old: "alpha\n",
            new: "beta\n",
          },
        ],
      },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(fs.readFileSync(path.join(targetRepo, "src/example.txt"), "utf8"), "beta\n");
    const initialResponse = JSON.parse(fs.readFileSync(path.join(evidenceDir, "local-runner-response.json"), "utf8"));
    assert.equal(initialResponse.parse_status, "FAIL");
    assert.ok(initialResponse.raw_response_path.endsWith("local-runner-raw-response.txt"));
    assert.ok(fs.existsSync(path.join(evidenceDir, "local-runner-raw-response.txt")));
    const repairResponse = JSON.parse(fs.readFileSync(path.join(evidenceDir, "local-runner-repair-response.json"), "utf8"));
    assert.equal(repairResponse.parse_status, "PASS");
    const report = JSON.parse(fs.readFileSync(path.join(evidenceDir, "local-runner-result.json"), "utf8"));
    assert.equal(report.status, "PASS");
    assert.equal(report.repair_loops, 1);
    assert.equal(report.parse_repair.status, "PASS");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

process.stdout.write("PASS local-fileops-runner tests\n");
