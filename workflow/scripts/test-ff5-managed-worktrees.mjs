#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");
const script = path.join(rootDir, "workflow/scripts/ff5-managed-worktrees.mjs");
const governanceScript = path.join(rootDir, "workflow/scripts/ff5-session-governance.mjs");

function runGit(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function run(args, { env = process.env } = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: rootDir,
    encoding: "utf8",
    env,
    maxBuffer: 20 * 1024 * 1024,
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

function runAsync(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: rootDir,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(stderr || stdout));
      else resolve(JSON.parse(stdout));
    });
  });
}

function runGovernance(args, env) {
  return spawnSync(process.execPath, [governanceScript, ...args], {
    cwd: rootDir,
    encoding: "utf8",
    env,
    maxBuffer: 20 * 1024 * 1024,
  });
}

function initRepo(temp) {
  const source = path.join(temp, "source");
  const origin = path.join(temp, "origin.git");
  const staging = path.join(temp, "staging.git");
  fs.mkdirSync(source, { recursive: true });
  runGit(temp, ["init", "--bare", origin]);
  runGit(temp, ["init", "--bare", staging]);
  runGit(source, ["init", "-b", "main"]);
  runGit(source, ["config", "user.name", "FF5 Test"]);
  runGit(source, ["config", "user.email", "ff5@example.invalid"]);
  fs.mkdirSync(path.join(source, "src"), { recursive: true });
  fs.writeFileSync(path.join(source, "src", "example.txt"), "alpha\n");
  runGit(source, ["add", "src/example.txt"]);
  runGit(source, ["commit", "-m", "initial fixture"]);
  runGit(source, ["remote", "add", "origin", origin]);
  runGit(source, ["remote", "add", "staging", staging]);
  runGit(source, ["push", "-u", "origin", "main"]);
  runGit(source, ["push", "-u", "staging", "main"]);
  return { source, origin, staging };
}

function commitAndPush(worktree, remote, branch, content) {
  fs.writeFileSync(path.join(worktree, "src", "example.txt"), content);
  runGit(worktree, ["add", "src/example.txt"]);
  runGit(worktree, ["commit", "-m", `fixture ${content.trim()}`]);
  runGit(worktree, ["push", "-u", remote, branch]);
}

function assertRegistryMatchesWorktrees(source, intake) {
  const listed = runGit(source, ["worktree", "list", "--porcelain"])
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length));
  for (const task of intake.uncompleted_tasks) {
    assert.ok(listed.includes(task.worktree_path), `missing Git worktree for ${task.slice_id}`);
  }
}

{
  const help = spawnSync(path.join(rootDir, "ff5"), ["worktrees", "--help"], {
    cwd: rootDir,
    encoding: "utf8",
  });
  assert.equal(help.status, 0, help.stderr || help.stdout);
  assert.match(help.stdout, /worktrees create/);
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-managed-worktrees-"));
  const evidence = path.join(temp, "evidence");
  const state = path.join(temp, "state");
  const env = { ...process.env, FF5_MANAGED_WORKTREE_STATE_DIR: state, NODE_ENV: "test" };
  const { source } = initRepo(temp);

  try {
    const sourceEvidence = parseFailure(run([
      "create", "--target-repo", source, "--slice-id", "S99-source-evidence", "--evidence-dir", path.join(source, ".ff5-evidence"), "--json",
    ], { env }));
    assert.match(sourceEvidence.error, /evidence.*outside.*source/i);
    const worktreeEvidence = parseFailure(run([
      "create", "--target-repo", source, "--slice-id", "S99-worktree-evidence",
      "--evidence-dir", path.join(path.dirname(source), ".ff5-worktrees", "source", "unsafe-evidence"), "--json",
    ], { env }));
    assert.match(worktreeEvidence.error, /evidence.*outside.*managed worktree root/i);
    fs.writeFileSync(path.join(source, ".ff5-test-dry-source-dirty"), "dirty source\n");
    const dryDirtySource = parseFailure(run([
      "create", "--target-repo", source, "--slice-id", "S99-dry-dirty", "--evidence-dir", evidence, "--dry-run", "--json",
    ], { env }));
    assert.match(dryDirtySource.error, /source target repo must be clean/);
    fs.rmSync(path.join(source, ".ff5-test-dry-source-dirty"), { force: true });
    const dryMissingRemote = parseFailure(run([
      "create", "--target-repo", source, "--slice-id", "S99-dry-remote", "--evidence-dir", evidence, "--remote", "missing", "--dry-run", "--json",
    ], { env }));
    assert.match(dryMissingRemote.error, /managed remote does not exist/);

    const created = parse(run([
      "create", "--target-repo", source, "--slice-id", "S99-main", "--evidence-dir", evidence, "--json",
    ], { env }));
    assert.equal(created.status, "PASS");
    assert.equal(created.record.status, "initializing");
    assert.notEqual(created.worktree_path, source);
    assert.equal(created.worktree.path, created.worktree_path);
    assert.equal(created.worktree.branch, created.record.branch);
    assert.ok(created.worktree_path.startsWith(path.join(path.dirname(fs.realpathSync(source)), ".ff5-worktrees", "source", "S99-main")));
    assert.equal(runGit(source, ["status", "--porcelain"]), "");

    const intake = parse(run(["intake", "--target-repo", source, "--json"], { env }));
    assert.equal(intake.uncompleted_tasks.length, 1);
    assert.equal(intake.uncompleted_tasks[0].slice_id, "S99-main");
    assert.equal(intake.uncompleted_tasks[0].status, "initializing");
    assertRegistryMatchesWorktrees(source, intake);

    const resumeWithoutDecision = parseFailure(run([
      "resume", "--target-repo", source, "--slice-id", "S99-main", "--json",
    ], { env }));
    assert.match(resumeWithoutDecision.error, /user-decision/);
    const resumed = parse(run([
      "resume", "--target-repo", source, "--slice-id", "S99-main", "--user-decision", "User chose resume in fixture.", "--json",
    ], { env }));
    assert.equal(resumed.record.user_decision, "User chose resume in fixture.");

    const ledger = parse(runGovernance([
      "init", "--slice-id", "S99-main", "--managed-worktree-id", "S99-main",
      "--managed-source-repo", source,
      "--target-repo", created.worktree_path, "--evidence-dir", evidence, "--json",
    ], env)).ledger_path;

    const initializing = parse(run([
      "create", "--target-repo", source, "--slice-id", "S99-initializing", "--evidence-dir", evidence, "--json",
    ], { env }));
    const initializingClose = parseFailure(run([
      "close", "--target-repo", source, "--slice-id", "S99-initializing", "--user-acceptance", "User accepted fixture.", "--confirm-teardown", "--json",
    ], { env }));
    assert.match(initializingClose.error, /active/);

    const bound = parse(run([
      "bind", "--target-repo", source, "--slice-id", "S99-main", "--ledger", ledger, "--json",
    ], { env }));
    assert.equal(bound.record.status, "active");

    const registryPath = parse(run(["intake", "--target-repo", source, "--json"], { env })).registry_path;
    const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
    const mainRecord = registry.records.find((item) => item.id === "S99-main");
    const originalWorktreePath = mainRecord.worktree_path;
    mainRecord.worktree_path = source;
    fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);
    const tamperedClose = parseFailure(run([
      "close", "--target-repo", source, "--slice-id", "S99-main", "--user-acceptance", "User accepted fixture.", "--confirm-teardown", "--json",
    ], { env }));
    assert.match(tamperedClose.error, /registry invariant/);
    mainRecord.worktree_path = originalWorktreePath;
    fs.writeFileSync(registryPath, `${JSON.stringify(registry, null, 2)}\n`);

    fs.writeFileSync(path.join(source, ".ff5-test-source-dirty"), "dirty source\n");
    const dirtySourceResume = parseFailure(run([
      "resume", "--target-repo", source, "--slice-id", "S99-main", "--user-decision", "Fixture source-cleanliness check.", "--json",
    ], { env }));
    assert.match(dirtySourceResume.error, /source target repo must be clean/);
    fs.rmSync(path.join(source, ".ff5-test-source-dirty"), { force: true });

    const noCommittedChanges = parseFailure(run([
      "close", "--target-repo", source, "--slice-id", "S99-main", "--user-acceptance", "User accepted fixture.", "--confirm-teardown", "--json",
    ], { env }));
    assert.match(noCommittedChanges.error, /no committed slice changes/);

    const bootstrap = parse(run([
      "create", "--target-repo", source, "--slice-id", "S99-bootstrap", "--evidence-dir", evidence, "--json",
    ], { env }));
    const bootstrappedFailure = parse(run([
      "bootstrap-failed", "--target-repo", source, "--slice-id", bootstrap.record.id, "--reason", "fixture governance initialization failed", "--json",
    ], { env }));
    assert.equal(bootstrappedFailure.record.status, "bootstrap_failed");
    const intakeAfterBootstrapFailure = parse(run(["intake", "--target-repo", source, "--json"], { env }));
    assert.equal(intakeAfterBootstrapFailure.uncompleted_tasks.find((item) => item.slice_id === "S99-bootstrap").status, "bootstrap_failed");

    const concurrent = await Promise.all([
      runAsync(["create", "--target-repo", source, "--slice-id", "S99-concurrent-a", "--evidence-dir", evidence, "--json"], env),
      runAsync(["create", "--target-repo", source, "--slice-id", "S99-concurrent-b", "--evidence-dir", evidence, "--json"], env),
    ]);
    assert.equal(concurrent.length, 2);
    const afterConcurrent = parse(run(["intake", "--target-repo", source, "--json"], { env }));
    assert.equal(afterConcurrent.uncompleted_tasks.length, 5);
    assertRegistryMatchesWorktrees(source, afterConcurrent);

    const createFailure = parseFailure(run([
      "create", "--target-repo", source, "--slice-id", "S99-create-failed", "--evidence-dir", evidence, "--json",
    ], { env: { ...env, FF5_MANAGED_WORKTREE_TEST_AFTER_REGISTER: "fail-create" } }));
    assert.match(createFailure.error, /managed worktree create failed/);
    const intakeAfterCreateFailure = parse(run(["intake", "--target-repo", source, "--json"], { env }));
    assert.equal(intakeAfterCreateFailure.uncompleted_tasks.find((item) => item.slice_id === "S99-create-failed").status, "create_failed");

    const replaced = parse(run([
      "create", "--target-repo", source, "--slice-id", "S99-replaced", "--evidence-dir", evidence, "--json",
    ], { env }));
    runGit(source, ["worktree", "remove", replaced.worktree_path]);
    fs.mkdirSync(replaced.worktree_path, { recursive: true });
    const replacedResume = parseFailure(run([
      "resume", "--target-repo", source, "--slice-id", "S99-replaced", "--user-decision", "Fixture replaced-path check.", "--json",
    ], { env }));
    assert.match(replacedResume.error, /not registered by Git/);
    const replacementLedger = path.join(evidence, "replacement-ledger.json");
    fs.writeFileSync(replacementLedger, "{}\n");
    const replacedBind = parseFailure(run([
      "bind", "--target-repo", source, "--slice-id", "S99-replaced", "--ledger", replacementLedger, "--json",
    ], { env }));
    assert.match(replacedBind.error, /not registered by Git/);

    const lockPath = afterConcurrent.registry_path.replace(/\.json$/, ".lock");
    fs.mkdirSync(path.dirname(lockPath), { recursive: true });
    fs.writeFileSync(lockPath, "fixture lock\n");
    const locked = parseFailure(run([
      "resume", "--target-repo", source, "--slice-id", "S99-bootstrap", "--user-decision", "Fixture lock check.", "--json",
    ], { env }));
    assert.match(locked.error, /REGISTRY_LOCKED/);
    fs.rmSync(lockPath, { force: true });

    const branch = created.record.branch;
    commitAndPush(created.worktree_path, "origin", branch, "beta\n");
    const noAcceptance = parseFailure(run([
      "close", "--target-repo", source, "--slice-id", "S99-main", "--confirm-teardown", "--json",
    ], { env }));
    assert.match(noAcceptance.error, /user-acceptance/);

    fs.writeFileSync(path.join(created.worktree_path, ".ff5-test-dirty"), "dirty\n");
    const dirty = parseFailure(run([
      "close", "--target-repo", source, "--slice-id", "S99-main", "--user-acceptance", "User accepted fixture.", "--confirm-teardown", "--json",
    ], { env }));
    assert.match(dirty.error, /uncommitted changes/);
    fs.rmSync(path.join(created.worktree_path, ".ff5-test-dirty"), { force: true });

    fs.writeFileSync(path.join(created.worktree_path, "src", "example.txt"), "gamma\n");
    runGit(created.worktree_path, ["add", "src/example.txt"]);
    runGit(created.worktree_path, ["commit", "-m", "unpushed fixture"]);
    const unpushed = parseFailure(run([
      "close", "--target-repo", source, "--slice-id", "S99-main", "--user-acceptance", "User accepted fixture.", "--confirm-teardown", "--json",
    ], { env }));
    assert.match(unpushed.error, /remote ref/);
    runGit(created.worktree_path, ["push", "origin", branch]);

    const savedLedger = fs.readFileSync(ledger, "utf8");
    fs.writeFileSync(ledger, "{}\n");
    const invalidLedgerClose = parseFailure(run([
      "close", "--target-repo", source, "--slice-id", "S99-main", "--user-acceptance", "User accepted fixture.", "--confirm-teardown", "--json",
    ], { env }));
    assert.match(invalidLedgerClose.error, /governance ledger/i);
    assert.equal(fs.existsSync(created.worktree_path), true);
    fs.writeFileSync(ledger, savedLedger);

    const removalFailure = parseFailure(run([
      "close", "--target-repo", source, "--slice-id", "S99-main", "--user-acceptance", "User accepted fixture.", "--confirm-teardown", "--json",
    ], {
      env: { ...env, FF5_MANAGED_WORKTREE_TEST_BEFORE_REMOVE: "dirty-file" },
    }));
    assert.match(removalFailure.error, /worktree remove/);
    assert.equal(fs.existsSync(path.join(evidence, "worktree-closeout.md")), false);
    fs.rmSync(path.join(created.worktree_path, ".ff5-test-remove-blocker"), { force: true });

    const closed = parse(run([
      "close", "--target-repo", source, "--slice-id", "S99-main", "--user-acceptance", "User accepted fixture.", "--confirm-teardown", "--json",
    ], { env }));
    assert.equal(closed.record.status, "closed");
    assert.equal(closed.governance_binding, "bound");
    assert.equal(fs.existsSync(created.worktree_path), false);
    assert.equal(fs.existsSync(path.join(evidence, "worktree-closeout.md")), true);
    const closedLedger = JSON.parse(fs.readFileSync(ledger, "utf8"));
    assert.equal(closedLedger.managed_worktree.id, "S99-main");
    assert.equal(closedLedger.managed_worktree.pushed_head, closed.record.pushed_head);
    assert.equal(closedLedger.managed_worktree.closeout_artifact, fs.realpathSync(path.join(evidence, "worktree-closeout.md")));
    assert.equal(runGit(source, ["status", "--porcelain"]), "");

    const reusedSlice = parseFailure(run([
      "create", "--target-repo", source, "--slice-id", "S99-main", "--evidence-dir", evidence, "--json",
    ], { env }));
    assert.match(reusedSlice.error, /already exists/);

    const stagingEvidence = path.join(temp, "staging-evidence");
    const stagingCreated = parse(run([
      "create", "--target-repo", source, "--slice-id", "S99-staging", "--evidence-dir", stagingEvidence, "--remote", "staging", "--json",
    ], { env }));
    const stagingLedger = parse(runGovernance([
      "init", "--slice-id", "S99-staging", "--managed-worktree-id", "S99-staging",
      "--managed-source-repo", source,
      "--target-repo", stagingCreated.worktree_path, "--evidence-dir", stagingEvidence, "--json",
    ], env)).ledger_path;
    parse(run([
      "bind", "--target-repo", source, "--slice-id", "S99-staging", "--ledger", stagingLedger, "--json",
    ], { env }));
    commitAndPush(stagingCreated.worktree_path, "origin", stagingCreated.record.branch, "staging-beta\n");
    const wrongRemote = parseFailure(run([
      "close", "--target-repo", source, "--slice-id", "S99-staging", "--user-acceptance", "User accepted staging fixture.", "--confirm-teardown", "--json",
    ], { env }));
    assert.match(wrongRemote.error, /recorded remote ref/);
    runGit(stagingCreated.worktree_path, ["push", "-u", "staging", stagingCreated.record.branch]);
    const savedStagingLedger = fs.readFileSync(stagingLedger, "utf8");
    const stagingPartial = parseFailure(run([
      "close", "--target-repo", source, "--slice-id", "S99-staging", "--user-acceptance", "User accepted staging fixture.", "--confirm-teardown", "--json",
    ], { env: { ...env, FF5_MANAGED_WORKTREE_TEST_BEFORE_GOVERNANCE_BINDING: "corrupt-ledger" } }));
    assert.equal(stagingPartial.status, "PARTIAL");
    assert.equal(stagingPartial.record.status, "closed");
    assert.equal(fs.existsSync(stagingCreated.worktree_path), false);
    fs.writeFileSync(stagingLedger, savedStagingLedger);
    const stagingClosed = parse(run([
      "close", "--target-repo", source, "--slice-id", "S99-staging", "--user-acceptance", "User accepted staging fixture.", "--confirm-teardown", "--json",
    ], { env }));
    assert.equal(stagingClosed.record.remote_name, "staging");
    assert.equal(stagingClosed.record.status, "closed");
    assert.equal(stagingClosed.governance_binding, "bound");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

process.stdout.write("PASS test-ff5-managed-worktrees\n");
