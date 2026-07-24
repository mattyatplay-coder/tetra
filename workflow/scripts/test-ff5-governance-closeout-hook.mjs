#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");
const governance = path.join(rootDir, "workflow/scripts/ff5-session-governance.mjs");
const hook = path.join(rootDir, ".claude/hooks/ff5-governance-closeout.sh");
const stages = ["orchestrate", "recall", "research", "approach", "plan", "build", "review", "deploy", "memory", "knowledge", "close"];

function command(args) {
  return spawnSync(process.execPath, [governance, ...args], { cwd: rootDir, encoding: "utf8" });
}

function parse(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

function parseHook(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim() ? JSON.parse(result.stdout) : null;
}

function markAll(ledger, evidence) {
  for (const stage of stages) {
    const dir = path.join(evidence, "artifacts");
    fs.mkdirSync(dir, { recursive: true });
    const names = stage === "review" ? ["code-review.md"]
      : stage === "memory" ? ["memory-receipt.md"]
        : stage === "knowledge" ? ["feature-doc.md", "teach.md"]
          : stage === "close" ? ["handoff.md"]
            : [`${stage}.md`];
    const args = ["mark", "--ledger", ledger, "--stage", stage, "--status", "complete"];
    for (const name of names) {
      const file = path.join(dir, name);
      fs.writeFileSync(file, `${stage}\n`);
      args.push("--artifact", file);
    }
    parse(command([...args, "--json"]));
  }
}

{
  const inactive = spawnSync("bash", [hook], { cwd: rootDir, input: "{}", encoding: "utf8" });
  assert.equal(parseHook(inactive), null);
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-governance-hook-"));
  const target = path.join(temp, "target");
  const evidence = path.join(temp, "evidence");
  fs.mkdirSync(target);
  try {
    const init = parse(command([
      "init", "--slice-id", "S99-hook-fixture", "--target-repo", target,
      "--evidence-dir", evidence,
      "--ui-review", "waived",
      "--ui-review-reason", "CLI fixture has no rendered UI surface.",
      "--ui-review-approval", "User approved the S99 CLI-only waiver.",
      "--json",
    ]));
    const env = {
      ...process.env,
      FF5_ROOT: rootDir,
      FF5_GOVERNANCE_ENFORCE: "1",
      FF5_GOVERNANCE_LEDGER: init.ledger_path,
    };
    const incomplete = spawnSync("bash", [hook], {
      cwd: rootDir,
      env,
      input: JSON.stringify({ last_assistant_message: "The task is complete." }),
      encoding: "utf8",
    });
    assert.equal(parseHook(incomplete).continue, false);
    const noJqFallback = spawnSync("bash", [hook], {
      cwd: rootDir,
      env: { ...env, PATH: "/opt/homebrew/bin:/usr/bin:/bin" },
      input: JSON.stringify({ last_assistant_message: "The task is complete." }),
      encoding: "utf8",
    });
    assert.equal(parseHook(noJqFallback).continue, false);
    const progress = spawnSync("bash", [hook], {
      cwd: rootDir,
      env,
      input: JSON.stringify({ last_assistant_message: "I am still investigating the test failure." }),
      encoding: "utf8",
    });
    assert.equal(parseHook(progress), null);
    markAll(init.ledger_path, evidence);
    const complete = spawnSync("bash", [hook], {
      cwd: rootDir,
      env,
      input: JSON.stringify({ last_assistant_message: "The task is complete." }),
      encoding: "utf8",
    });
    assert.equal(parseHook(complete), null);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

process.stdout.write("PASS test-ff5-governance-closeout-hook\n");
