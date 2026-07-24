#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");
const script = path.join(rootDir, "workflow/scripts/ff5-claude-launcher.mjs");
const managedScript = path.join(rootDir, "workflow/scripts/ff5-managed-worktrees.mjs");

function run(args, { env = process.env } = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: rootDir,
    encoding: "utf8",
    env,
    maxBuffer: 10 * 1024 * 1024,
  });
}

function runManaged(args, env) {
  return spawnSync(process.execPath, [managedScript, ...args], {
    cwd: rootDir,
    encoding: "utf8",
    env,
    maxBuffer: 10 * 1024 * 1024,
  });
}

function parse(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

function parseFailure(result) {
  assert.notEqual(result.status, 0, "command unexpectedly succeeded");
  return JSON.parse(result.stdout);
}

function runGit(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function initRepo(temp) {
  const source = path.join(temp, "agentos-development");
  const origin = path.join(temp, "origin.git");
  fs.mkdirSync(source, { recursive: true });
  runGit(temp, ["init", "--bare", origin]);
  runGit(source, ["init", "-b", "main"]);
  runGit(source, ["config", "user.name", "FF5 Test"]);
  runGit(source, ["config", "user.email", "ff5@example.invalid"]);
  fs.writeFileSync(path.join(source, "README.md"), "fixture\n");
  runGit(source, ["add", "README.md"]);
  runGit(source, ["commit", "-m", "initial fixture"]);
  runGit(source, ["remote", "add", "origin", origin]);
  runGit(source, ["push", "-u", "origin", "main"]);
  return source;
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-claude-launcher-"));
  const source = initRepo(temp);
  const symlink = path.join(temp, "source-link");
  const evidence = path.join(temp, "evidence");
  const state = path.join(temp, "state");
  const env = {
    ...process.env,
    NODE_ENV: "test",
    FF5_MANAGED_WORKTREE_STATE_DIR: state,
    FF5_CLAUDE_COMMAND: "true",
  };
  fs.symlinkSync(source, symlink);

  try {
    const first = parse(run([
      "--target-repo", symlink,
      "--slice-id", "S99-first",
      "--evidence-dir", evidence,
      "--dry-run",
      "--json",
    ], { env }));
    assert.equal(first.status, "DRY_RUN");
    assert.equal(first.source_repo, fs.realpathSync(source));
    assert.notEqual(first.target_repo, fs.realpathSync(source));
    assert.equal(first.target_repo, path.join(path.dirname(fs.realpathSync(source)), ".ff5-worktrees", "agentos-development", "S99-first"));
    assert.equal(first.target_workspace, first.target_repo);
    assert.equal(first.env.FF5_SOURCE_REPO, fs.realpathSync(source));
    assert.equal(first.env.FF5_MANAGED_WORKTREE_ID, "S99-first");
    assert.equal(first.env.AGENTOS_WORKSPACE, first.target_repo);
    assert.equal(first.env.AGENTOS_VAULT, path.join(path.dirname(fs.realpathSync(source)), "agentos-vault"));
    assert.ok(first.args.includes("--add-dir"));
    assert.ok(first.args.includes(first.target_repo));
    assert.equal(fs.existsSync(first.target_repo), false, "Dry run must not create a linked checkout.");
    assert.equal(fs.existsSync(path.join(evidence, "session-governance.json")), false, "Dry run must not initialize governance.");
    assert.equal(parse(runManaged(["intake", "--target-repo", source, "--json"], env)).uncompleted_tasks.length, 0);

    const open = parse(runManaged([
      "create", "--target-repo", source, "--slice-id", "S99-open", "--evidence-dir", evidence, "--json",
    ], env));
    assert.equal(open.record.status, "initializing");

    const decisionRequired = parseFailure(run([
      "--target-repo", source,
      "--slice-id", "S99-blocked",
      "--evidence-dir", evidence,
      "--dry-run",
      "--json",
    ], { env }));
    assert.match(decisionRequired.error, /UNFINISHED_PROJECT_DECISION_REQUIRED/);

    const startNew = parse(run([
      "--target-repo", source,
      "--slice-id", "S99-start-new",
      "--evidence-dir", evidence,
      "--start-new",
      "--user-decision", "User chose a new fixture task despite S99-open.",
      "--dry-run",
      "--json",
    ], { env }));
    assert.equal(startNew.status, "DRY_RUN");
    assert.equal(startNew.target_repo, path.join(path.dirname(fs.realpathSync(source)), ".ff5-worktrees", "agentos-development", "S99-start-new"));

    const evidenceMismatch = parseFailure(run([
      "--target-repo", source,
      "--resume", "S99-open",
      "--user-decision", "User attempted to resume S99-open with the wrong evidence directory.",
      "--evidence-dir", path.join(temp, "wrong-evidence"),
      "--dry-run",
      "--json",
    ], { env }));
    assert.match(evidenceMismatch.error, /evidence-dir/);

    const resumePlan = parse(run([
      "--target-repo", source,
      "--resume", "S99-open",
      "--user-decision", "User chose to resume S99-open.",
      "--evidence-dir", evidence,
      "--dry-run",
      "--json",
    ], { env }));
    assert.equal(resumePlan.managed_worktree.id, "S99-open");
    assert.equal(resumePlan.target_repo, open.worktree_path);

    const resumed = parse(run([
      "--target-repo", source,
      "--resume", "S99-open",
      "--user-decision", "User chose to resume S99-open.",
      "--evidence-dir", evidence,
      "--json",
    ], { env }));
    assert.equal(resumed.status, "READY");
    assert.equal(resumed.target_repo, open.worktree_path);
    assert.equal(resumed.managed_worktree.id, "S99-open");
    const intakeAfterResume = parse(runManaged(["intake", "--target-repo", source, "--json"], env));
    assert.equal(intakeAfterResume.uncompleted_tasks.find((item) => item.slice_id === "S99-open").status, "active");
    assert.ok(fs.existsSync(resumed.governance_ledger));

    const activeResumeFailure = parseFailure(run([
      "--target-repo", source,
      "--resume", "S99-open",
      "--user-decision", "User attempted an invalid policy update for S99-open.",
      "--evidence-dir", evidence,
      "--ui-review", "waived",
      "--json",
    ], { env }));
    assert.match(activeResumeFailure.error, /governance|waiver/i);
    const intakeAfterActiveFailure = parse(runManaged(["intake", "--target-repo", source, "--json"], env));
    assert.equal(intakeAfterActiveFailure.uncompleted_tasks.find((item) => item.slice_id === "S99-open").status, "active");

    const bootstrapFailure = parseFailure(run([
      "--target-repo", source,
      "--slice-id", "S99-bootstrap-failed",
      "--evidence-dir", path.join(temp, "bootstrap-evidence"),
      "--start-new",
      "--user-decision", "User chose a new task for bootstrap-failure coverage.",
      "--ui-review", "waived",
      "--json",
    ], { env }));
    assert.match(bootstrapFailure.error, /governance|waiver/i);
    const intakeAfterFailure = parse(runManaged(["intake", "--target-repo", source, "--json"], env));
    assert.equal(intakeAfterFailure.uncompleted_tasks.find((item) => item.slice_id === "S99-bootstrap-failed").status, "bootstrap_failed");
    assert.equal(runGit(source, ["status", "--porcelain"]), "", "Launcher must not dirty the source checkout.");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

process.stdout.write("PASS test-ff5-claude-launcher\n");
