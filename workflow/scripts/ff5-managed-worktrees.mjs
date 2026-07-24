#!/usr/bin/env node

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);
const governanceScript = path.join(scriptDir, "ff5-session-governance.mjs");
const schemaVersion = "1.0.0";
const lockAttempts = 200;
const lockWaitMs = 25;
const gitTimeoutMs = 30_000;

function usage() {
  return `Usage:
  ./ff5 worktrees create --target-repo <source-repo> --slice-id <id> --evidence-dir <dir> [--base <ref>] [--remote <name>] [--dry-run] [--json]
  ./ff5 worktrees intake --target-repo <source-repo> [--json]
  ./ff5 worktrees status --target-repo <source-repo> [--json]
  ./ff5 worktrees resume --target-repo <source-repo> --slice-id <id> --user-decision <reference> [--json]
  ./ff5 worktrees bind --target-repo <source-repo> --slice-id <id> --ledger <file> [--json]
  ./ff5 worktrees bootstrap-failed --target-repo <source-repo> --slice-id <id> --reason <text> [--json]
  ./ff5 worktrees close --target-repo <source-repo> --slice-id <id> --user-acceptance <reference> --confirm-teardown [--json]
`;
}

function fail(message) {
  throw new Error(message);
}

function parseArgs(argv) {
  const first = argv[0] || "";
  const options = {
    command: ["--help", "-h", "help"].includes(first) ? "" : first,
    help: ["--help", "-h", "help"].includes(first),
    json: false,
    dryRun: false,
    confirmTeardown: false,
  };
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--json") {
      options.json = true;
      continue;
    }
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (arg === "--confirm-teardown") {
      options.confirmTeardown = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (!arg.startsWith("--")) fail(`Unexpected argument: ${arg}`);
    const key = arg.slice(2).replace(/-([a-z])/g, (_, char) => char.toUpperCase());
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) fail(`${arg} requires a value`);
    options[key] = value;
    index += 1;
  }
  return options;
}

function now() {
  return new Date().toISOString();
}

function sleep(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function runGit(repo, args, { allowFailure = false } = {}) {
  const result = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
    timeout: gitTimeoutMs,
    killSignal: "SIGTERM",
  });
  if (result.error) {
    fail(`git ${args.join(" ")} could not complete: ${result.error.message}`);
  }
  if (!allowFailure && result.status !== 0) {
    fail(result.stderr.trim() || result.stdout.trim() || `git ${args.join(" ")} failed`);
  }
  return result;
}

function commandOutput(result) {
  return (result.stdout || "").trim();
}

function resolveSourceRepo(value) {
  if (!value) fail("--target-repo is required");
  const candidate = path.resolve(value);
  if (!fs.existsSync(candidate) || !fs.statSync(candidate).isDirectory()) {
    fail(`--target-repo is not a directory: ${candidate}`);
  }
  const topLevel = commandOutput(runGit(candidate, ["rev-parse", "--show-toplevel"]));
  const sourceRepo = fs.realpathSync(topLevel);
  if (fs.realpathSync(candidate) !== sourceRepo) {
    fail(`--target-repo must be the source repository root: ${sourceRepo}`);
  }
  const worktrees = gitWorktrees(sourceRepo);
  if (!worktrees.length || worktrees[0] !== sourceRepo) {
    fail(`--target-repo must be the primary source checkout: ${sourceRepo}`);
  }
  return sourceRepo;
}

function requireSliceId(value) {
  if (!value) fail("--slice-id is required");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) fail(`Invalid --slice-id: ${value}`);
  return value;
}

function safeSegment(value) {
  return String(value).replace(/[^A-Za-z0-9._-]/g, "_");
}

function defaultWorktreeRoot(sourceRepo) {
  return path.join(path.dirname(sourceRepo), ".ff5-worktrees", safeSegment(path.basename(sourceRepo)));
}

function defaultWorktreePath(sourceRepo, sliceId) {
  return path.join(defaultWorktreeRoot(sourceRepo), sliceId);
}

function canonicalPath(value) {
  const resolved = path.resolve(value);
  let existingAncestor = resolved;
  const suffix = [];
  while (!fs.existsSync(existingAncestor)) {
    const parent = path.dirname(existingAncestor);
    if (parent === existingAncestor) return resolved;
    suffix.unshift(path.basename(existingAncestor));
    existingAncestor = parent;
  }
  return path.join(fs.realpathSync(existingAncestor), ...suffix);
}

function branchName(sourceRepo, sliceId) {
  return `ff5-worktree/${safeSegment(path.basename(sourceRepo))}/${sliceId}`;
}

function resolveCommit(repo, ref) {
  if (!ref || ref.startsWith("-")) fail(`Invalid base ref: ${ref || "(empty)"}`);
  return commandOutput(runGit(repo, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`]));
}

function stateDirectory() {
  const testOverride = process.env.NODE_ENV === "test" ? process.env.FF5_MANAGED_WORKTREE_STATE_DIR : "";
  return path.resolve(testOverride || path.join(rootDir, ".ff5-state", "managed-worktrees"));
}

function registryPaths(sourceRepo) {
  const key = crypto.createHash("sha256").update(sourceRepo).digest("hex").slice(0, 16);
  const directory = stateDirectory();
  return {
    directory,
    file: path.join(directory, `${key}.json`),
    lock: path.join(directory, `${key}.lock`),
  };
}

function emptyRegistry(sourceRepo) {
  return {
    schema_version: schemaVersion,
    source_repo: sourceRepo,
    created_at: now(),
    updated_at: now(),
    records: [],
  };
}

function readRegistry(sourceRepo) {
  const { file } = registryPaths(sourceRepo);
  if (!fs.existsSync(file)) return emptyRegistry(sourceRepo);
  let registry;
  try {
    registry = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    fail(`Could not parse registry ${file}: ${error.message}`);
  }
  if (!registry || registry.schema_version !== schemaVersion || registry.source_repo !== sourceRepo || !Array.isArray(registry.records)) {
    fail(`Invalid managed-worktree registry: ${file}`);
  }
  return registry;
}

function writeRegistry(sourceRepo, registry) {
  const { directory, file } = registryPaths(sourceRepo);
  fs.mkdirSync(directory, { recursive: true });
  registry.updated_at = now();
  const temporary = path.join(directory, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(temporary, `${JSON.stringify(registry, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporary, file);
}

function withRegistryLock(sourceRepo, operation) {
  const { directory, lock } = registryPaths(sourceRepo);
  fs.mkdirSync(directory, { recursive: true });
  let descriptor;
  for (let attempt = 0; attempt < lockAttempts; attempt += 1) {
    try {
      descriptor = fs.openSync(lock, "wx", 0o600);
      fs.writeFileSync(descriptor, `${JSON.stringify({ source_repo: sourceRepo, pid: process.pid, created_at: now() })}\n`);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      sleep(lockWaitMs);
    }
  }
  if (descriptor === undefined) {
    fail(`REGISTRY_LOCKED: ${lock}. A prior session may still be active; inspect the lock and run intake before recovery.`);
  }
  try {
    return operation();
  } finally {
    try { fs.closeSync(descriptor); } catch {}
    try { fs.unlinkSync(lock); } catch {}
  }
}

function gitWorktrees(sourceRepo) {
  const output = commandOutput(runGit(sourceRepo, ["worktree", "list", "--porcelain"]));
  return output
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length))
    .map((item) => path.resolve(item))
    .map((item) => (fs.existsSync(item) ? fs.realpathSync(item) : item));
}

function hasLocalBranch(sourceRepo, branch) {
  return runGit(sourceRepo, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], { allowFailure: true }).status === 0;
}

function cleanStatus(repo) {
  return commandOutput(runGit(repo, ["status", "--porcelain", "--untracked-files=all"]));
}

function sourceBranch(sourceRepo) {
  const result = runGit(sourceRepo, ["symbolic-ref", "--quiet", "--short", "HEAD"], { allowFailure: true });
  return result.status === 0 ? commandOutput(result) : "HEAD";
}

function findRecord(registry, sliceId) {
  const record = registry.records.find((item) => item.id === sliceId);
  if (!record) fail(`No managed worktree is registered for slice ${sliceId}`);
  return record;
}

function validateRecordInvariant(sourceRepo, record) {
  const expectedPath = canonicalPath(defaultWorktreePath(sourceRepo, record.id));
  const expectedBranch = branchName(sourceRepo, record.id);
  const expectedRemoteRef = `refs/heads/${expectedBranch}`;
  if (record.schema_version !== schemaVersion) fail(`managed worktree registry invariant violated: unsupported record schema for ${record.id}`);
  if (record.source_repo !== sourceRepo) fail(`managed worktree registry invariant violated: source repo mismatch for ${record.id}`);
  if (canonicalPath(record.worktree_path) !== expectedPath) {
    fail(`managed worktree registry invariant violated: ${record.id} is outside its deterministic managed path`);
  }
  if (record.branch !== expectedBranch) fail(`managed worktree registry invariant violated: branch mismatch for ${record.id}`);
  if (record.remote_ref !== expectedRemoteRef) fail(`managed worktree registry invariant violated: remote ref mismatch for ${record.id}`);
  if (!/^[0-9a-f]{40,64}$/i.test(record.base_sha || "")) {
    fail(`managed worktree registry invariant violated: invalid frozen base SHA for ${record.id}`);
  }
  resolveEvidenceDir(sourceRepo, record.evidence_dir);
}

function registeredWorktreePath(sourceRepo, record) {
  validateRecordInvariant(sourceRepo, record);
  if (!fs.existsSync(record.worktree_path)) fail(`managed worktree path is missing: ${record.worktree_path}`);
  const worktreePath = fs.realpathSync(record.worktree_path);
  if (!gitWorktrees(sourceRepo).includes(worktreePath)) {
    fail(`managed worktree is not registered by Git: ${record.worktree_path}`);
  }
  if (sourceBranch(worktreePath) !== record.branch) {
    fail(`managed worktree branch does not match its registry record: ${record.branch}`);
  }
  return worktreePath;
}

function validateGovernanceLedger(sourceRepo, record, ledgerPath) {
  if (!ledgerPath) fail("governance ledger is required before managed closeout");
  const resolvedLedger = canonicalPath(ledgerPath);
  if (!fs.existsSync(resolvedLedger) || !fs.statSync(resolvedLedger).isFile()) {
    fail(`governance ledger is missing: ${resolvedLedger}`);
  }
  let ledger;
  try {
    ledger = JSON.parse(fs.readFileSync(resolvedLedger, "utf8"));
  } catch (error) {
    fail(`governance ledger cannot be parsed: ${error.message}`);
  }
  if (!ledger || ledger.schema_version !== schemaVersion || ledger.slice_id !== record.id) {
    fail("governance ledger does not match the managed slice");
  }
  if (canonicalPath(ledger.ff5_root || "") !== canonicalPath(rootDir)) {
    fail("governance ledger belongs to a different FF5 root");
  }
  if (canonicalPath(ledger.target_repo || "") !== canonicalPath(record.worktree_path)) {
    fail("governance ledger target does not match the managed worktree");
  }
  if (canonicalPath(ledger.evidence_dir || "") !== canonicalPath(record.evidence_dir)) {
    fail("governance ledger evidence directory does not match the managed worktree record");
  }
  if (!ledger.managed_worktree || ledger.managed_worktree.id !== record.id) {
    fail("governance ledger is missing the matching managed worktree identity");
  }
  if (canonicalPath(ledger.managed_worktree.source_repo || "") !== sourceRepo) {
    fail("governance ledger source does not match the managed worktree record");
  }
  return { path: resolvedLedger, ledger };
}

function sourceStatusForRecord(sourceRepo, record, worktrees) {
  const present = fs.existsSync(record.worktree_path) && worktrees.includes(path.resolve(record.worktree_path));
  const dirty = present ? cleanStatus(record.worktree_path) : null;
  return {
    slice_id: record.id,
    status: record.status,
    worktree_path: record.worktree_path,
    branch: record.branch,
    evidence_dir: record.evidence_dir,
    governance_ledger: record.governance_ledger || null,
    exists: present,
    dirty: dirty === null ? null : Boolean(dirty),
    user_decision: record.user_decision || null,
    bootstrap_error: record.bootstrap_error || null,
  };
}

function pathIsWithin(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== "..");
}

function resolveEvidenceDir(sourceRepo, value) {
  if (!value) fail("--evidence-dir is required");
  const evidenceDir = canonicalPath(value);
  const sourceRoot = canonicalPath(sourceRepo);
  const worktreeRoot = canonicalPath(defaultWorktreeRoot(sourceRepo));
  if (pathIsWithin(sourceRoot, evidenceDir)) {
    fail(`--evidence-dir must be outside the primary source checkout: ${evidenceDir}`);
  }
  if (pathIsWithin(worktreeRoot, evidenceDir)) {
    fail(`--evidence-dir must be outside the managed worktree root: ${evidenceDir}`);
  }
  const allowedRoots = [
    canonicalPath(path.join(rootDir, ".ff5-evidence")),
    canonicalPath(os.tmpdir()),
    canonicalPath("/tmp"),
  ];
  if (!allowedRoots.some((root) => pathIsWithin(root, evidenceDir))) {
    fail(`--evidence-dir must be inside FF5 .ff5-evidence, /tmp, or the platform temporary directory: ${evidenceDir}`);
  }
  return evidenceDir;
}

function validateCreatePreconditions(sourceRepo, remoteName) {
  if (cleanStatus(sourceRepo)) fail(`source target repo must be clean before managed worktree creation: ${sourceRepo}`);
  if (runGit(sourceRepo, ["remote", "get-url", remoteName], { allowFailure: true }).status !== 0) {
    fail(`managed remote does not exist: ${remoteName}`);
  }
}

function redactedError(error) {
  return String(error?.message || error || "managed worktree creation failed").replace(/[\r\n]+/g, " ").slice(0, 1000);
}

function intake(sourceRepo, command = "intake") {
  const registry = readRegistry(sourceRepo);
  const worktrees = gitWorktrees(sourceRepo);
  const uncompletedTasks = registry.records
    .filter((record) => record.status !== "closed")
    .map((record) => sourceStatusForRecord(sourceRepo, record, worktrees));
  const registered = new Set(registry.records.map((record) => path.resolve(record.worktree_path)));
  const root = defaultWorktreeRoot(sourceRepo);
  const orphaned = worktrees
    .filter((worktree) => worktree !== sourceRepo && pathIsWithin(root, worktree) && !registered.has(path.resolve(worktree)))
    .map((worktree_path) => ({ worktree_path, reason: "Git linked worktree is beneath the FF5 managed root but has no registry record." }));
  const warnings = [
    ...uncompletedTasks.filter((task) => !task.exists).map((task) => `registered worktree is missing: ${task.worktree_path}`),
    ...orphaned.map((item) => `orphaned managed worktree: ${item.worktree_path}`),
  ];
  return {
    command: `ff5-managed-worktrees ${command}`,
    status: "PASS",
    source_repo: sourceRepo,
    registry_path: registryPaths(sourceRepo).file,
    managed_worktree_root: root,
    uncompleted_tasks: uncompletedTasks,
    orphaned_managed_worktrees: orphaned,
    warnings,
  };
}

function detectDefaultBranch(sourceRepo, remoteName) {
  const head = runGit(sourceRepo, ["symbolic-ref", "--quiet", `refs/remotes/${remoteName}/HEAD`], { allowFailure: true });
  if (head.status === 0) {
    const match = head.stdout.trim().match(/refs\/remotes\/[^/]+\/(.+)$/);
    if (match) return match[1];
  }
  // remote add (vs clone) never sets refs/remotes/<r>/HEAD — ask the remote.
  const probe = runGit(sourceRepo, ["ls-remote", "--symref", remoteName, "HEAD"], { allowFailure: true });
  if (probe.status === 0) {
    const match = probe.stdout.match(/^ref:\s+refs\/heads\/(\S+)\s+HEAD/m);
    if (match) return match[1];
  }
  return "main";
}

// Freshness gate: every new worktree bases off the remote default branch,
// fetched NOW. Basing off "whatever branch the checkout is parked on" is how
// shipped work silently vanished (checkouts sat on stale feature branches).
// --base remains an explicit, recorded override.
function freshRemoteBase(sourceRepo, remoteName) {
  if (runGit(sourceRepo, ["remote", "get-url", remoteName], { allowFailure: true }).status !== 0) {
    fail(`managed remote does not exist: ${remoteName}`);
  }
  const branch = detectDefaultBranch(sourceRepo, remoteName);
  const fetch = runGit(sourceRepo, ["fetch", remoteName, branch], { allowFailure: true });
  if (fetch.status !== 0) {
    fail(`freshness gate: could not fetch ${remoteName}/${branch} (${(fetch.stderr || fetch.stdout || "").trim()}). Fix connectivity, or pass --base <ref> only if you explicitly accept a possibly-stale base`);
  }
  return `refs/remotes/${remoteName}/${branch}`;
}

function create(options) {
  const sourceRepo = resolveSourceRepo(options.targetRepo);
  const sliceId = requireSliceId(options.sliceId);
  const evidenceDir = resolveEvidenceDir(sourceRepo, options.evidenceDir);
  const remoteName = options.remote || "origin";
  const baseRef = options.base || freshRemoteBase(sourceRepo, remoteName);
  const worktreePath = defaultWorktreePath(sourceRepo, sliceId);
  const buildRecord = (baseSha) => ({
    schema_version: schemaVersion,
    id: sliceId,
    source_repo: sourceRepo,
    worktree_path: worktreePath,
    branch: branchName(sourceRepo, sliceId),
    base_ref: baseRef,
    base_sha: baseSha,
    evidence_dir: evidenceDir,
    created_at: now(),
    status: "initializing",
    user_decision: options.userDecision || "",
    governance_ledger: "",
    bootstrap_error: "",
    remote_name: remoteName,
    remote_ref: `refs/heads/${branchName(sourceRepo, sliceId)}`,
    user_acceptance: "",
    pushed_head: "",
    closeout_artifact: "",
    closed_at: "",
  });
  if (options.dryRun) {
    validateCreatePreconditions(sourceRepo, remoteName);
    const plannedRecord = buildRecord(resolveCommit(sourceRepo, baseRef));
    return {
      command: "ff5-managed-worktrees create",
      status: "DRY_RUN",
      source_repo: sourceRepo,
      worktree_path: worktreePath,
      worktree: { path: worktreePath, branch: plannedRecord.branch },
      record: plannedRecord,
      registry_path: registryPaths(sourceRepo).file,
    };
  }
  return withRegistryLock(sourceRepo, () => {
    validateCreatePreconditions(sourceRepo, remoteName);
    const plannedRecord = buildRecord(resolveCommit(sourceRepo, baseRef));
    const registry = readRegistry(sourceRepo);
    if (registry.records.some((record) => record.id === sliceId)) {
      fail(`managed worktree id already exists in the registry: ${sliceId}; choose a new slice id or inspect its recorded history`);
    }
    if (fs.existsSync(worktreePath)) fail(`managed worktree path already exists: ${worktreePath}`);
    if (hasLocalBranch(sourceRepo, plannedRecord.branch)) fail(`managed worktree branch already exists: ${plannedRecord.branch}`);
    registry.records.push(plannedRecord);
    writeRegistry(sourceRepo, registry);
    try {
      if (process.env.NODE_ENV === "test" && process.env.FF5_MANAGED_WORKTREE_TEST_AFTER_REGISTER === "fail-create") {
        throw new Error("test create hook requested a post-registration failure");
      }
      fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
      const result = runGit(sourceRepo, ["worktree", "add", "-b", plannedRecord.branch, worktreePath, plannedRecord.base_sha], { allowFailure: true });
      if (result.status !== 0) {
        throw new Error((result.stderr || result.stdout || "git worktree add failed").trim());
      }
      plannedRecord.worktree_path = fs.realpathSync(worktreePath);
      writeRegistry(sourceRepo, registry);
      return {
        command: "ff5-managed-worktrees create",
        status: "PASS",
        source_repo: sourceRepo,
        worktree_path: plannedRecord.worktree_path,
        worktree: { path: plannedRecord.worktree_path, branch: plannedRecord.branch },
        record: plannedRecord,
        registry_path: registryPaths(sourceRepo).file,
      };
    } catch (error) {
      plannedRecord.status = "create_failed";
      plannedRecord.bootstrap_error = redactedError(error);
      try {
        writeRegistry(sourceRepo, registry);
      } catch (registryError) {
        fail(`managed worktree create failed: ${plannedRecord.bootstrap_error}; registry failure: ${redactedError(registryError)}`);
      }
      fail(`managed worktree create failed: ${plannedRecord.bootstrap_error}`);
    }
  });
}

function resume(options) {
  const sourceRepo = resolveSourceRepo(options.targetRepo);
  const sliceId = requireSliceId(options.sliceId);
  if (!options.userDecision) fail("--user-decision is required to resume a managed worktree");
  return withRegistryLock(sourceRepo, () => {
    if (cleanStatus(sourceRepo)) fail(`source target repo must be clean before managed worktree resume: ${sourceRepo}`);
    const registry = readRegistry(sourceRepo);
    const record = findRecord(registry, sliceId);
    if (record.status === "closed") fail(`managed worktree ${sliceId} is already closed`);
    const worktreePath = registeredWorktreePath(sourceRepo, record);
    record.user_decision = options.userDecision;
    record.resumed_at = now();
    writeRegistry(sourceRepo, registry);
    return {
      command: "ff5-managed-worktrees resume",
      status: "PASS",
      source_repo: sourceRepo,
      worktree_path: worktreePath,
      worktree: { path: worktreePath, branch: record.branch },
      record,
      registry_path: registryPaths(sourceRepo).file,
    };
  });
}

function bind(options) {
  const sourceRepo = resolveSourceRepo(options.targetRepo);
  const sliceId = requireSliceId(options.sliceId);
  if (!options.ledger) fail("--ledger is required");
  const ledger = canonicalPath(options.ledger);
  if (!fs.existsSync(ledger) || !fs.statSync(ledger).isFile()) fail(`--ledger is not a file: ${ledger}`);
  return withRegistryLock(sourceRepo, () => {
    const registry = readRegistry(sourceRepo);
    const record = findRecord(registry, sliceId);
    registeredWorktreePath(sourceRepo, record);
    if (!["initializing", "bootstrap_failed", "active"].includes(record.status)) {
      fail(`managed worktree ${sliceId} cannot bind from status ${record.status}`);
    }
    const governed = validateGovernanceLedger(sourceRepo, record, ledger);
    record.status = "active";
    record.governance_ledger = governed.path;
    record.bootstrap_error = "";
    record.bound_at = now();
    writeRegistry(sourceRepo, registry);
    return {
      command: "ff5-managed-worktrees bind",
      status: "PASS",
      source_repo: sourceRepo,
      record,
      registry_path: registryPaths(sourceRepo).file,
    };
  });
}

function bootstrapFailed(options) {
  const sourceRepo = resolveSourceRepo(options.targetRepo);
  const sliceId = requireSliceId(options.sliceId);
  if (!options.reason) fail("--reason is required");
  return withRegistryLock(sourceRepo, () => {
    const registry = readRegistry(sourceRepo);
    const record = findRecord(registry, sliceId);
    validateRecordInvariant(sourceRepo, record);
    if (record.status === "closed") fail(`managed worktree ${sliceId} is already closed`);
    record.status = "bootstrap_failed";
    record.bootstrap_error = String(options.reason).replace(/[\r\n]+/g, " ").slice(0, 1000);
    record.bootstrap_failed_at = now();
    writeRegistry(sourceRepo, registry);
    return {
      command: "ff5-managed-worktrees bootstrap-failed",
      status: "PASS",
      source_repo: sourceRepo,
      record,
      registry_path: registryPaths(sourceRepo).file,
    };
  });
}

function writeAttemptArtifact(record, localHead) {
  fs.mkdirSync(record.evidence_dir, { recursive: true });
  const file = path.join(record.evidence_dir, "worktree-closeout-attempt.md");
  const body = [
    "# Managed worktree closeout attempt",
    "",
    `- Slice: \`${record.id}\``,
    `- Source repo: \`${record.source_repo}\``,
    `- Worktree: \`${record.worktree_path}\``,
    `- Branch: \`${record.branch}\``,
    `- Local HEAD: \`${localHead}\``,
    `- Recorded remote ref: \`${record.remote_name} ${record.remote_ref}\``,
    "- Final closeout evidence is intentionally not written until Git removes the worktree.",
    "",
  ].join("\n");
  fs.writeFileSync(file, body);
  return file;
}

function writeFinalCloseoutArtifact(record) {
  fs.mkdirSync(record.evidence_dir, { recursive: true });
  const file = path.join(record.evidence_dir, "worktree-closeout.md");
  const body = [
    "# Managed worktree closeout",
    "",
    "- Status: PASS",
    `- Slice: \`${record.id}\``,
    `- Source repo: \`${record.source_repo}\``,
    `- Removed worktree: \`${record.worktree_path}\``,
    `- Branch: \`${record.branch}\``,
    `- Remote proof: \`${record.remote_name} ${record.remote_ref}\` = \`${record.pushed_head}\``,
    `- User acceptance: ${record.user_acceptance}`,
    `- Closed at: ${record.closed_at}`,
    "- Governance closeout binding: pending; run the FF5 governance binding step before marking Stage 11 complete.",
    "",
  ].join("\n");
  fs.writeFileSync(file, body);
  return file;
}

function governanceBindingFailure(result) {
  if (result.error) return result.error.message;
  const output = String(result.stderr || result.stdout || "governance binding failed").trim();
  try {
    return JSON.parse(output).error || output;
  } catch {
    return output;
  }
}

function bindGovernanceCloseout(sourceRepo, registry, record) {
  if (!record.governance_ledger) {
    record.governance_closeout_status = "not_bound";
    record.governance_closeout_error = "No governance ledger is registered for this managed worktree.";
    writeRegistry(sourceRepo, registry);
    return { status: "not_bound", error: record.governance_closeout_error };
  }
  if (process.env.NODE_ENV === "test" && process.env.FF5_MANAGED_WORKTREE_TEST_BEFORE_GOVERNANCE_BINDING === "corrupt-ledger") {
    fs.writeFileSync(record.governance_ledger, "{}\n");
  }
  const result = spawnSync(process.execPath, [
    governanceScript,
    "worktree-closeout",
    "--ledger", record.governance_ledger,
    "--managed-worktree-id", record.id,
    "--artifact", record.closeout_artifact,
    "--head", record.pushed_head,
    "--closed-at", record.closed_at,
    "--json",
  ], {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    timeout: gitTimeoutMs,
    killSignal: "SIGTERM",
  });
  if (result.status !== 0 || result.error) {
    record.governance_closeout_status = "pending";
    record.governance_closeout_error = governanceBindingFailure(result).replace(/[\r\n]+/g, " ").slice(0, 1000);
    writeRegistry(sourceRepo, registry);
    return { status: "pending", error: record.governance_closeout_error };
  }
  record.governance_closeout_status = "bound";
  record.governance_closeout_error = "";
  record.governance_closeout_bound_at = now();
  writeRegistry(sourceRepo, registry);
  return { status: "bound", error: "" };
}

function remoteRefHead(sourceRepo, remoteName, remoteRef) {
  const result = runGit(sourceRepo, ["ls-remote", "--heads", remoteName, remoteRef], { allowFailure: true });
  if (result.status !== 0) return "";
  const line = commandOutput(result).split("\n").find(Boolean) || "";
  return line.split(/\s+/)[0] || "";
}

function close(options) {
  const sourceRepo = resolveSourceRepo(options.targetRepo);
  const sliceId = requireSliceId(options.sliceId);
  if (options.remote) fail("--remote is accepted only by create; close uses the recorded remote");
  return withRegistryLock(sourceRepo, () => {
    const registry = readRegistry(sourceRepo);
    const record = findRecord(registry, sliceId);
    validateRecordInvariant(sourceRepo, record);
    if (record.status === "closed") {
      if (!record.closeout_artifact || !fs.existsSync(record.closeout_artifact)) {
        record.closeout_artifact = path.join(record.evidence_dir, "worktree-closeout.md");
        writeFinalCloseoutArtifact(record);
        writeRegistry(sourceRepo, registry);
      }
      const binding = bindGovernanceCloseout(sourceRepo, registry, record);
      return {
        command: "ff5-managed-worktrees close",
        status: binding.status === "bound" ? "PASS" : "PARTIAL",
        source_repo: sourceRepo,
        record,
        idempotent: true,
        governance_binding: binding.status,
        governance_error: binding.error || undefined,
      };
    }
    const blockers = [];
    if (record.status !== "active") blockers.push(`managed worktree must be active before closeout; current status: ${record.status}`);
    if (!options.userAcceptance) blockers.push("--user-acceptance is required");
    if (!options.confirmTeardown) blockers.push("--confirm-teardown is required");
    if (!fs.existsSync(record.worktree_path)) blockers.push(`managed worktree is missing: ${record.worktree_path}`);
    if (!blockers.length && !gitWorktrees(sourceRepo).includes(fs.realpathSync(record.worktree_path))) {
      blockers.push(`managed worktree is not registered by Git: ${record.worktree_path}`);
    }
    if (!blockers.length && sourceBranch(record.worktree_path) !== record.branch) {
      blockers.push(`managed worktree branch does not match its registry record: ${record.branch}`);
    }
    if (!blockers.length && cleanStatus(record.worktree_path)) blockers.push("managed worktree has uncommitted changes");
    let localHead = "";
    if (!blockers.length) {
      localHead = commandOutput(runGit(record.worktree_path, ["rev-parse", "HEAD"]));
      const ahead = Number.parseInt(commandOutput(runGit(record.worktree_path, ["rev-list", "--count", `${record.base_sha}..HEAD`])), 10);
      if (!Number.isFinite(ahead) || ahead < 1) blockers.push("managed worktree branch has no committed slice changes");
      const remoteHead = remoteRefHead(sourceRepo, record.remote_name, record.remote_ref);
      if (!remoteHead || remoteHead !== localHead) blockers.push("recorded remote ref does not equal worktree HEAD");
    }
    if (!blockers.length) {
      try {
        validateGovernanceLedger(sourceRepo, record, record.governance_ledger);
      } catch (error) {
        blockers.push(`governance ledger is not valid for managed closeout: ${error.message}`);
      }
    }
    if (blockers.length) fail(`CLOSEOUT_BLOCKED: ${blockers.join("; ")}`);
    writeAttemptArtifact(record, localHead);
    if (process.env.NODE_ENV === "test" && process.env.FF5_MANAGED_WORKTREE_TEST_BEFORE_REMOVE === "dirty-file") {
      fs.writeFileSync(path.join(record.worktree_path, ".ff5-test-remove-blocker"), "test hook\n");
    }
    const removal = runGit(sourceRepo, ["worktree", "remove", record.worktree_path], { allowFailure: true });
    if (removal.status !== 0) {
      fail(`git worktree remove failed: ${(removal.stderr || removal.stdout || "unknown failure").trim()}`);
    }
    record.status = "closed";
    record.user_acceptance = options.userAcceptance;
    record.pushed_head = localHead;
    record.closed_at = now();
    record.closeout_artifact = path.join(record.evidence_dir, "worktree-closeout.md");
    writeRegistry(sourceRepo, registry);
    writeFinalCloseoutArtifact(record);
    const binding = bindGovernanceCloseout(sourceRepo, registry, record);
    return {
      command: "ff5-managed-worktrees close",
      status: binding.status === "bound" ? "PASS" : "PARTIAL",
      source_repo: sourceRepo,
      record,
      governance_binding: binding.status,
      governance_error: binding.error || undefined,
    };
  });
}

function print(report, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${report.status} ${report.command}\n`);
  if (report.error) process.stdout.write(`- ERROR ${report.error}\n`);
  if (report.worktree_path) process.stdout.write(`- Worktree: ${report.worktree_path}\n`);
  if (report.uncompleted_tasks) process.stdout.write(`- Uncompleted tasks: ${report.uncompleted_tasks.length}\n`);
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
    if (options.help || !options.command) {
      process.stdout.write(usage());
      return;
    }
    const handlers = {
      create,
      intake: (opts) => intake(resolveSourceRepo(opts.targetRepo), "intake"),
      status: (opts) => intake(resolveSourceRepo(opts.targetRepo), "status"),
      resume,
      bind,
      "bootstrap-failed": bootstrapFailed,
      close,
    };
    const handler = handlers[options.command];
    if (!handler) fail(`Unknown command: ${options.command}`);
    const report = handler(options);
    print(report, options.json);
    if (!["PASS", "DRY_RUN"].includes(report.status)) process.exitCode = 1;
  } catch (error) {
    print({ command: `ff5-managed-worktrees ${options?.command || ""}`.trim(), status: "FAIL", error: error.message }, options?.json);
    process.exitCode = 1;
  }
}

main();
