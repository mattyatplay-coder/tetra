#!/usr/bin/env node

import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");
const script = path.join(rootDir, "workflow/scripts/ff5-session-governance.mjs");
const stages = ["orchestrate", "recall", "research", "approach", "plan", "build", "review", "deploy", "memory", "knowledge", "close"];

function run(args, { env = process.env } = {}) {
  return spawnSync(process.execPath, [script, ...args], {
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

function artifactArgs(stage, evidenceDir) {
  const dir = path.join(evidenceDir, "artifacts");
  fs.mkdirSync(dir, { recursive: true });
  const names = stage === "review" ? ["code-review.md"]
    : stage === "memory" ? ["memory-receipt.md"]
      : stage === "knowledge" ? ["feature-doc.md", "teach.md"]
        : stage === "close" ? ["handoff.md"]
          : [`${stage}.md`];
  return names.flatMap((name) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, `${stage}\n`);
    return ["--artifact", file];
  });
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-session-governance-"));
  const target = path.join(temp, "target");
  const evidence = path.join(temp, "evidence");
  const canonicalChecklist = path.join(rootDir, "workflow/SESSION_CHECKLIST.md");
  const originalChecklist = fs.readFileSync(canonicalChecklist, "utf8");
  fs.mkdirSync(target, { recursive: true });

  try {
    const init = parse(run([
      "init",
      "--slice-id", "S99-governance-fixture",
      "--target-repo", target,
      "--evidence-dir", evidence,
      "--ui-review", "waived",
      "--ui-review-reason", "CLI fixture has no rendered UI surface.",
      "--ui-review-approval", "User approved the S99 CLI-only waiver.",
      "--json",
    ]));
    assert.equal(init.status, "INITIALIZED");
    assert.equal(Object.keys(init.ledger.stages).length, stages.length);
    assert.equal(init.ledger.target_repo, fs.realpathSync(target));
    assert.equal(init.ledger.target_workspace, fs.realpathSync(target));
    assert.equal(init.ledger.target_parent, path.dirname(fs.realpathSync(target)));
    assert.ok(fs.existsSync(init.ledger.session_checklist));
    assert.match(fs.readFileSync(init.ledger.session_checklist, "utf8"), /Session status/);
    assert.equal(fs.readFileSync(canonicalChecklist, "utf8"), originalChecklist);

    const outOfOrder = run([
      "mark", "--ledger", init.ledger_path, "--stage", "build", "--status", "complete",
      ...artifactArgs("build", evidence), "--json",
    ]);
    assert.notEqual(outOfOrder.status, 0, "A later stage cannot be completed before earlier stages.");
    assert.match(outOfOrder.stdout, /cannot advance/);

    const incomplete = run(["check", "--ledger", init.ledger_path, "--json"]);
    assert.notEqual(incomplete.status, 0, "A new ledger must not pass closeout.");

    for (const stage of stages) {
      const result = parse(run([
        "mark",
        "--ledger", init.ledger_path,
        "--stage", stage,
        "--status", "complete",
        ...artifactArgs(stage, evidence),
        "--note", `${stage} evidence verified`,
        "--json",
      ]));
      assert.equal(result.status, "UPDATED");
    }

    const complete = parse(run(["check", "--ledger", init.ledger_path, "--json"]));
    assert.equal(complete.status, "PASS");
    assert.match(fs.readFileSync(init.ledger.session_checklist, "utf8"), /\| 10 \| Knowledge \| complete \|/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-session-waiver-"));
  const target = path.join(temp, "target");
  const evidence = path.join(temp, "evidence");
  fs.mkdirSync(target);

  try {
    const init = parse(run([
      "init",
      "--slice-id", "S99-waiver-fixture",
      "--target-repo", target,
      "--evidence-dir", evidence,
      "--json",
    ]));
    for (const stage of ["orchestrate", "recall"]) {
      parse(run([
        "mark", "--ledger", init.ledger_path, "--stage", stage, "--status", "complete",
        ...artifactArgs(stage, evidence), "--json",
      ]));
    }
    const waiver = path.join(evidence, "research-waiver.md");
    fs.writeFileSync(waiver, "User approved research waiver.\n");
    const missingApproval = run([
      "mark", "--ledger", init.ledger_path, "--stage", "research", "--status", "skipped",
      "--artifact", waiver, "--skip-reason", "No external prior art is needed.", "--json",
    ]);
    assert.notEqual(missingApproval.status, 0, "Skipped stages require an explicit user approval reference.");
    const waived = parse(run([
      "mark", "--ledger", init.ledger_path, "--stage", "research", "--status", "skipped",
      "--artifact", waiver, "--skip-reason", "No external prior art is needed.",
      "--user-approval", "User approved S99 research waiver in chat 2026-07-12.", "--json",
    ]));
    assert.equal(waived.ledger.stages.research.status, "skipped");
    assert.match(waived.ledger.stages.research.user_approval, /approved/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-session-managed-worktree-"));
  const source = path.join(temp, "source");
  const managedWorktreeId = "S99-managed-worktree";
  const target = path.join(temp, ".ff5-worktrees", "source", managedWorktreeId);
  const evidence = path.join(temp, "evidence");
  const state = path.join(temp, "state");
  const head = "0123456789012345678901234567890123456789";
  const closedAt = "2026-07-12T00:00:00.000Z";
  const env = { ...process.env, NODE_ENV: "test", FF5_MANAGED_WORKTREE_STATE_DIR: state };
  fs.mkdirSync(source);
  fs.mkdirSync(target, { recursive: true });

  try {
    const initial = parse(run([
      "init",
      "--slice-id", managedWorktreeId,
      "--managed-worktree-id", managedWorktreeId,
      "--managed-source-repo", source,
      "--target-repo", target,
      "--evidence-dir", evidence,
      "--json",
    ], { env }));
    assert.equal(initial.ledger.managed_worktree.id, managedWorktreeId);
    assert.equal(initial.ledger.artifact_policy.review.bughunt_ui.mode, "pending");

    const resumed = parse(run([
      "init",
      "--slice-id", managedWorktreeId,
      "--managed-worktree-id", managedWorktreeId,
      "--managed-source-repo", source,
      "--target-repo", target,
      "--evidence-dir", evidence,
      "--ui-review", "waived",
      "--ui-review-reason", "Managed CLI fixture has no rendered UI surface.",
      "--ui-review-approval", "User approved the S99 managed CLI waiver.",
      "--json",
    ], { env }));
    assert.equal(resumed.status, "RESUMED");
    assert.equal(resumed.ledger.artifact_policy.review.bughunt_ui.mode, "waived");
    assert.match(resumed.ledger.artifact_policy.review.bughunt_ui.user_approval, /approved/);

    for (const stage of stages.slice(0, -1)) {
      const result = parse(run([
        "mark", "--ledger", resumed.ledger_path, "--stage", stage, "--status", "complete",
        ...artifactArgs(stage, evidence), "--json",
      ], { env }));
      assert.equal(result.status, "UPDATED");
    }

    const handoff = path.join(evidence, "handoff.md");
    const closeout = path.join(evidence, "worktree-closeout.md");
    fs.writeFileSync(handoff, "handoff\n");
    fs.writeFileSync(closeout, "post-remove closeout\n");
    const closeBeforeBinding = run([
      "mark", "--ledger", resumed.ledger_path, "--stage", "close", "--status", "complete",
      "--artifact", handoff, "--artifact", closeout, "--json",
    ], { env });
    assert.notEqual(closeBeforeBinding.status, 0, "Managed close must not pass before post-remove binding.");
    assert.match(closeBeforeBinding.stdout, /managed worktree closeout/i);

    const mismatch = run([
      "worktree-closeout", "--ledger", resumed.ledger_path, "--managed-worktree-id", "S99-other",
      "--artifact", closeout, "--head", head,
      "--closed-at", closedAt, "--json",
    ], { env });
    assert.notEqual(mismatch.status, 0, "A foreign managed worktree must not bind closeout evidence.");
    assert.match(mismatch.stdout, /does not match/);

    const forged = run([
      "worktree-closeout", "--ledger", resumed.ledger_path, "--managed-worktree-id", managedWorktreeId,
      "--artifact", closeout, "--head", head,
      "--closed-at", closedAt, "--json",
    ], { env });
    assert.notEqual(forged.status, 0, "A closeout binding must require the manager's closed registry record.");
    assert.match(forged.stdout, /registry/i);

    fs.rmSync(target, { recursive: true, force: true });
    fs.mkdirSync(state, { recursive: true });
    const sourceRepo = fs.realpathSync(source);
    const registryPath = path.join(state, `${crypto.createHash("sha256").update(sourceRepo).digest("hex").slice(0, 16)}.json`);
    fs.writeFileSync(registryPath, `${JSON.stringify({
      schema_version: "1.0.0",
      source_repo: sourceRepo,
      records: [{
        schema_version: "1.0.0",
        id: managedWorktreeId,
        source_repo: sourceRepo,
        worktree_path: target,
        status: "closed",
        pushed_head: head,
        closed_at: closedAt,
        closeout_artifact: closeout,
      }],
    }, null, 2)}\n`);

    const bound = parse(run([
      "worktree-closeout", "--ledger", resumed.ledger_path, "--managed-worktree-id", managedWorktreeId,
      "--artifact", closeout, "--head", head,
      "--closed-at", closedAt, "--json",
    ], { env }));
    assert.equal(bound.ledger.managed_worktree.pushed_head, head);
    assert.equal(bound.ledger.managed_worktree.closeout_artifact, fs.realpathSync(closeout));

    const closed = parse(run([
      "mark", "--ledger", resumed.ledger_path, "--stage", "close", "--status", "complete",
      "--artifact", handoff, "--json",
    ], { env }));
    assert.equal(closed.ledger.stages.close.status, "complete");
    assert.equal(parse(run(["check", "--ledger", resumed.ledger_path, "--json"], { env })).status, "PASS");
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

process.stdout.write("PASS test-ff5-session-governance\n");
