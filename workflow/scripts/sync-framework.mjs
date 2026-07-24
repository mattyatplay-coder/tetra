#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);
const frameworkDir = path.join(rootDir, ".framework");
const lockPath = path.join(rootDir, "framework.lock.json");

function usage() {
  return `Usage:
  node workflow/scripts/sync-framework.mjs status [--json]
  node workflow/scripts/sync-framework.mjs sync [--json]

The sync command materializes .framework from framework.lock.json. The
.framework directory is generated and ignored by git.
`;
}

function readLock() {
  return JSON.parse(fs.readFileSync(lockPath, "utf8"));
}

function git(args, options = {}) {
  const result = spawnSync("git", args, {
    cwd: options.cwd || rootDir,
    encoding: "utf8",
    timeout: options.timeout || 120000,
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    args,
    status: result.status === null ? 1 : result.status,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    error: result.error ? result.error.message : null,
  };
}

function isGitRepo(dir) {
  return fs.existsSync(path.join(dir, ".git"));
}

function currentCommit() {
  if (!isGitRepo(frameworkDir)) return null;
  const result = git(["rev-parse", "HEAD"], { cwd: frameworkDir });
  return result.status === 0 ? result.stdout.trim() : null;
}

function dirtyStatus() {
  if (!isGitRepo(frameworkDir)) return null;
  const result = git(["status", "--porcelain"], { cwd: frameworkDir });
  return result.status === 0 ? result.stdout.trim() : null;
}

function buildStatus() {
  const lock = readLock();
  const upstream = lock.upstream_framework || {};
  const exists = fs.existsSync(frameworkDir);
  const gitRepo = exists && isGitRepo(frameworkDir);
  const commit = currentCommit();
  const dirty = dirtyStatus();
  const expectedCommit = upstream.commit;
  const status = !exists
    ? "MISSING"
    : !gitRepo
      ? "INVALID"
      : dirty
        ? "DIRTY"
        : commit !== expectedCommit
          ? "MISMATCH"
          : "PASS";

  return {
    schema_version: "1.0.0",
    status,
    framework_dir: ".framework",
    repo: upstream.repo,
    branch: upstream.branch,
    expected_commit: expectedCommit,
    current_commit: commit,
    dirty: dirty || "",
    generated: true,
  };
}

function ensureCleanMount(status) {
  if (status.status === "INVALID") {
    throw new Error(".framework exists but is not a git repository. Move it aside before syncing.");
  }
  if (status.status === "DIRTY") {
    throw new Error(".framework has local changes. Commit, discard, or move it before syncing.");
  }
}

function sync() {
  const lock = readLock();
  const upstream = lock.upstream_framework || {};
  if (!upstream.repo || !upstream.commit) {
    throw new Error("framework.lock.json is missing upstream_framework.repo or upstream_framework.commit");
  }

  let before = buildStatus();
  ensureCleanMount(before);

  if (!fs.existsSync(frameworkDir)) {
    const clone = git(["clone", upstream.repo, ".framework"], { cwd: rootDir });
    if (clone.status !== 0) {
      throw new Error(`git clone failed: ${clone.stderr || clone.stdout || clone.error}`);
    }
  } else {
    const fetch = git(["fetch", "origin"], { cwd: frameworkDir });
    if (fetch.status !== 0) {
      throw new Error(`git fetch failed: ${fetch.stderr || fetch.stdout || fetch.error}`);
    }
  }

  const checkout = git(["checkout", "--detach", upstream.commit], { cwd: frameworkDir });
  if (checkout.status !== 0) {
    throw new Error(`git checkout failed: ${checkout.stderr || checkout.stdout || checkout.error}`);
  }

  const after = buildStatus();
  return {
    command: "sync",
    status: after.status,
    before,
    after,
  };
}

function print(report, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }

  if (report.command === "sync") {
    process.stdout.write(`${report.status} framework sync\n`);
    process.stdout.write(`repo: ${report.after.repo}\n`);
    process.stdout.write(`commit: ${report.after.current_commit || "<missing>"}\n`);
    process.stdout.write(`mount: ${report.after.framework_dir}\n`);
    return;
  }

  process.stdout.write(`${report.status} framework status\n`);
  process.stdout.write(`repo: ${report.repo}\n`);
  process.stdout.write(`expected: ${report.expected_commit}\n`);
  process.stdout.write(`current: ${report.current_commit || "<missing>"}\n`);
  if (report.dirty) {
    process.stdout.write(`dirty:\n${report.dirty}\n`);
  }
  if (report.status === "MISSING") {
    process.stdout.write("next: ./ff5 sync-framework\n");
  }
}

function main() {
  const command = process.argv[2] || "status";
  const json = process.argv.includes("--json");

  try {
    if (command === "--help" || command === "help") {
      process.stdout.write(usage());
      return;
    }
    if (command === "status") {
      const report = buildStatus();
      print(report, json);
      if (report.status === "INVALID" || report.status === "DIRTY" || report.status === "MISMATCH") {
        process.exitCode = 1;
      }
      return;
    }
    if (command === "sync") {
      const report = sync();
      print(report, json);
      if (report.status !== "PASS") {
        process.exitCode = 1;
      }
      return;
    }
    throw new Error(`Unknown command: ${command}`);
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage()}`);
    process.exitCode = 2;
  }
}

main();
