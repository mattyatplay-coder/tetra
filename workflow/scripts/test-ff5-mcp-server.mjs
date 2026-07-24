#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");

function startServer(env = {}) {
  const child = spawn(process.execPath, ["workflow/scripts/ff5-mcp-server.mjs"], {
    cwd: rootDir,
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env,
      FF5_MCP_ALLOW_LIVE: "0",
      ...env,
    },
  });
  const responses = [];
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let index = buffer.indexOf("\n");
    while (index !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) {
        responses.push(JSON.parse(line));
      }
      index = buffer.indexOf("\n");
    }
  });
  return { child, responses };
}

function send(child, id, method, params = undefined) {
  const message = { jsonrpc: "2.0", id, method };
  if (params !== undefined) {
    message.params = params;
  }
  child.stdin.write(`${JSON.stringify(message)}\n`);
}

function sendNotification(child, method, params = undefined) {
  const message = { jsonrpc: "2.0", method };
  if (params !== undefined) {
    message.params = params;
  }
  child.stdin.write(`${JSON.stringify(message)}\n`);
}

function waitForResponse(responses, id, timeoutMs = 5000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const found = responses.find((response) => response.id === id);
      if (found) {
        resolve(found);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timed out waiting for response ${id}. Saw: ${JSON.stringify(responses, null, 2)}`));
        return;
      }
      setTimeout(tick, 25);
    };
    tick();
  });
}

function toolText(response) {
  assert.ifError(response.error);
  assert.equal(response.result.content[0].type, "text");
  return JSON.parse(response.result.content[0].text);
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-mcp-test-"));
const { child, responses } = startServer({
  FF5_MCP_ALLOWED_TARGET_ROOTS: temp,
  FF5_MCP_ALLOWED_EVIDENCE_ROOTS: temp,
});

try {
  const targetRepo = path.join(temp, "target");
  const evidenceDir = path.join(temp, "evidence");
  fs.mkdirSync(targetRepo, { recursive: true });
  fs.mkdirSync(evidenceDir, { recursive: true });

  send(child, 1, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: {
      name: "ff5-mcp-test",
      version: "0.1.0",
    },
  });
  const initialized = await waitForResponse(responses, 1);
  assert.equal(initialized.result.serverInfo.name, "ff5-mcp");
  assert.equal(initialized.result.protocolVersion, "2025-06-18");

  sendNotification(child, "notifications/initialized");

  send(child, 2, "tools/list");
  const tools = await waitForResponse(responses, 2);
  const names = tools.result.tools.map((tool) => tool.name);
  assert.ok(names.includes("ff5_doctor"));
  assert.ok(names.includes("ff5_dry_run_lane"));
  assert.ok(names.includes("ff5_run_lane_live"));
  assert.ok(names.includes("ff5_validate_lane_result"));
  assert.ok(names.includes("ff5_validate_product_loop"));

  send(child, 3, "tools/call", {
    name: "ff5_list_lanes",
    arguments: {},
  });
  const lanes = toolText(await waitForResponse(responses, 3));
  assert.equal(lanes.status, "OK");
  assert.equal(lanes.stdout.status, "PASS");
  assert.ok(lanes.stdout.lanes.some((lane) => lane.id === "model-registry-edit"));

  send(child, 4, "tools/call", {
    name: "ff5_dry_run_lane",
    arguments: {
      lane: "model-registry-edit",
      model: "claude-sonnet",
      evidence_dir: evidenceDir,
      target_repo: targetRepo,
      task_packet: "harness/task-packets/agentos/model-registry-edit.task-packet.json",
      non_interactive: true,
      max_budget_usd: 1.25,
    },
  });
  const dryRun = toolText(await waitForResponse(responses, 4));
  assert.equal(dryRun.status, "OK");
  assert.equal(dryRun.stdout.status, "DRY_RUN");
  assert.equal(dryRun.stdout.plan.lane.id, "model-registry-edit");
  assert.equal(dryRun.stdout.plan.model.id, "claude-sonnet");
  assert.equal(dryRun.stdout.plan.launch_mode, "non_interactive_print");

  send(child, 41, "tools/call", {
    name: "ff5_dry_run_lane",
    arguments: {
      lane: "ui-copy-control-tweak",
      model: "gemma-fable5-q6",
      evidence_dir: path.join(temp, "browser-evidence"),
      target_repo: targetRepo,
      task_packet: "harness/task-packets/agentos/ui-copy-control-tweak.task-packet.json",
      browser_proof_base_url: "http://localhost:3017",
      browser_proof_route: "/settings/preferences",
      browser_proof_expect_text: ["Interface Click Sounds"],
      browser_proof_click_text: "Interface Click Sounds",
      browser_proof_viewport: ["desktop=1440x900"],
    },
  });
  const browserDryRun = toolText(await waitForResponse(responses, 41));
  assert.equal(browserDryRun.status, "OK");
  assert.equal(browserDryRun.stdout.status, "DRY_RUN");
  assert.equal(browserDryRun.stdout.plan.browser_proof.enabled, true);
  assert.equal(browserDryRun.stdout.plan.browser_proof.base_url, "http://localhost:3017");
  assert.deepEqual(browserDryRun.stdout.plan.browser_proof.expect_text, ["Interface Click Sounds"]);
  assert.ok(browserDryRun.command.includes("--browser-proof-base-url"));
  assert.ok(browserDryRun.command.includes("--browser-proof-click-text"));

  send(child, 42, "tools/call", {
    name: "ff5_validate_product_loop",
    arguments: {
      evidence_dir: evidenceDir,
      target_repo: targetRepo,
    },
  });
  const productLoop = toolText(await waitForResponse(responses, 42));
  assert.equal(productLoop.status, "ERROR");
  assert.equal(productLoop.stdout.status, "FAIL");
  assert.equal(productLoop.stdout.command, "validate-product-loop");
  assert.ok(productLoop.command.includes("validate-product-loop"));

  send(child, 5, "tools/call", {
    name: "ff5_run_lane_live",
    arguments: {
      lane: "model-registry-edit",
      model: "claude-sonnet",
      evidence_dir: evidenceDir,
      target_repo: targetRepo,
      task_packet: "harness/task-packets/agentos/model-registry-edit.task-packet.json",
      non_interactive: true,
      max_budget_usd: 1.25,
      confirm_live_execution: "FF5_ENABLE_LAUNCH=1",
    },
  });
  const liveBlocked = await waitForResponse(responses, 5);
  assert.equal(liveBlocked.error.code, -32000);
  assert.match(liveBlocked.error.message, /Live lane execution is disabled/);
} finally {
  child.kill();
  fs.rmSync(temp, { recursive: true, force: true });
}

// A Claude session launched by ./ff5 claude provides its assigned target via
// FF5_TARGET_REPO. The MCP server must accept that portable runtime target
// without relying on a copied-machine fallback path.
const portableTemp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-mcp-portable-target-"));
const portableTarget = path.join(portableTemp, "agentos-development");
const portableEvidence = path.join(portableTemp, "evidence");
const portable = startServer({
  FF5_MCP_ALLOWED_TARGET_ROOTS: "",
  FF5_MCP_ALLOWED_EVIDENCE_ROOTS: portableTemp,
  FF5_TARGET_REPO: portableTarget,
  AGENTOS_WORKSPACE: portableTarget,
});

try {
  fs.mkdirSync(portableTarget, { recursive: true });
  fs.mkdirSync(portableEvidence, { recursive: true });
  send(portable.child, 101, "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "ff5-mcp-portable-target-test", version: "0.1.0" },
  });
  await waitForResponse(portable.responses, 101);
  sendNotification(portable.child, "notifications/initialized");
  send(portable.child, 102, "tools/call", {
    name: "ff5_dry_run_lane",
    arguments: {
      lane: "model-registry-edit",
      model: "claude-sonnet",
      evidence_dir: portableEvidence,
      target_repo: portableTarget,
      task_packet: "harness/task-packets/agentos/model-registry-edit.task-packet.json",
    },
  });
  const result = toolText(await waitForResponse(portable.responses, 102));
  assert.equal(result.status, "OK");
  assert.equal(result.stdout.status, "DRY_RUN");
  assert.equal(result.stdout.plan.target_repo, portableTarget);
} finally {
  portable.child.kill();
  fs.rmSync(portableTemp, { recursive: true, force: true });
}
