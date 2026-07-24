#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const { emitContractFromTeach } = await import("./emit-teach-contract.mjs");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-emit-teach-contract-"));

const teach = `# Bounded checklist correction

## Exact Build Steps

1. Read the packet before editing.
2. Change only the approved checklist line.

## Small-Model Task Packet

\`\`\`yaml
lane_id: tiny-mechanical
target_repo: <TARGET_REPO>
evidence_dir: <EVIDENCE_DIR>
summary: Make one approved checklist wording correction.
user_request: Change only workflow/SESSION_CHECKLIST.md.
allowed_files:
  - path: workflow/SESSION_CHECKLIST.md
    state: existing
forbidden_files:
  - .env
  - node_modules
validation_commands:
  - command: git diff --check -- workflow/SESSION_CHECKLIST.md
    cwd: <TARGET_REPO>
    required: true
required_artifacts:
  - gate-completion
success_criteria:
  - Only the approved checklist line changed.
capability_tier: tiny-mechanical
required_model_tier: small
discovery_evidence:
  - source: verified Teach fixture
    summary: Bounded documentation-only task.
\`\`\`
`;

try {
  const result = emitContractFromTeach(teach, temp, "fixture");
  const packet = JSON.parse(fs.readFileSync(result.jsonPath, "utf8"));
  assert.equal(packet.lane_id, "tiny-mechanical");
  assert.equal(packet.allowed_files[0].path, "workflow/SESSION_CHECKLIST.md");
  assert.equal(packet.discovery_evidence.length, 1);
  assert.ok(packet.content_hash);
  assert.ok(packet.preconditions.some((step) => step.includes("Read the packet")));
  const verify = spawnSync(process.execPath, [result.verifierPath, temp, result.jsonPath], {
    encoding: "utf8",
  });
  assert.equal(verify.status, 0, verify.stderr || verify.stdout);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

process.stdout.write("PASS test-emit-teach-contract\n");
