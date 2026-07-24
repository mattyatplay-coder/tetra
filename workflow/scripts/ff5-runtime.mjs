#!/usr/bin/env node

import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";
import { parseCli, splitList } from "./lib/cli.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);

const configPaths = {
  runtime: "configs/runtime.json",
  models: "configs/models/models.json",
  routes: "configs/routes/routes.json",
  services: "configs/services/services.json",
  lanes: "harness/lanes/golden-task-lanes.json",
  taskPacketSchema: "harness/task-packet.schema.json",
  scorecardSchema: "harness/scorecard.schema.json",
  frameworkLock: "framework.lock.json",
  schemas: "workflow/artifact-schemas",
  skillsManifest: "workflow/skill-import-manifest.json",
};

function usage() {
  return `Usage:
  node workflow/scripts/ff5-runtime.mjs doctor [--live] [--json]
  node workflow/scripts/ff5-runtime.mjs lanes [--json]
  node workflow/scripts/ff5-runtime.mjs routes [--json]
  node workflow/scripts/ff5-runtime.mjs services [--live] [--json]
  node workflow/scripts/ff5-runtime.mjs run-lane <lane-id> --model <model-id> --evidence-dir <dir> [--task-packet <file>] [--target-repo <dir>] [--browser-proof-base-url <url>] [--browser-proof-route <path>] [--browser-proof-expect-text <text>] [--browser-proof-click-text <text>] [--non-interactive] [--max-budget-usd <amount>] [--dry-run] [--json]
  node workflow/scripts/ff5-runtime.mjs benchmark-models --lanes <lane-ids> --models <model-ids> --evidence-root <dir> [--task-packet-dir <dir>] [--target-repo <dir>] [--non-interactive] [--max-budget-usd <amount>] [--dry-run] [--json]
  node workflow/scripts/ff5-runtime.mjs launch <profile-or-task-class> [--dry-run] [--json]
`;
}

function parseArgs(argv) {
  const command = argv[0] || "doctor";
  const rest = argv.slice(1);

  const { values, positionals } = parseCli(rest);

  const opts = {
    command,
    json: !!values.json,
    live: !!values.live,
    dryRun: !!values["dry-run"],
    nonInteractive: !!(values["non-interactive"] || values.print),
    browserProofExpectText: values["browser-proof-expect-text"] || [],
    browserProofClickText: values["browser-proof-click-text"] || [],
    browserProofViewports: values["browser-proof-viewport"] || [],
    target: positionals[0] || null,
    model: values.model || null,
    evidenceDir: values["evidence-dir"] || null,
    targetRepo: values["target-repo"] || null,
    taskPacket: values["task-packet"] || null,
    lanes: splitList(values.lanes || ""),
    models: splitList(values.models || ""),
    evidenceRoot: values["evidence-root"] || null,
    taskPacketDir: values["task-packet-dir"] || null,
    maxBudgetUsd: values["max-budget-usd"] || null,
    browserProofBaseUrl: values["browser-proof-base-url"] || null,
    browserProofRoute: values["browser-proof-route"] || null,
    browserProofPlaywrightDir: values["browser-proof-playwright-dir"] || null,
    browserProofAuthState: values["browser-proof-auth-state"] || null,
  };

  return opts;
}

function readJson(relativePath) {
  const fullPath = path.join(rootDir, relativePath);
  return JSON.parse(fs.readFileSync(fullPath, "utf8"));
}

function exists(relativePath) {
  return fs.existsSync(path.join(rootDir, relativePath));
}

function commandExists(command) {
  const result = spawnSync("sh", ["-lc", `command -v ${shellQuote(command)}`], {
    cwd: rootDir,
    encoding: "utf8",
  });
  return result.status === 0 ? result.stdout.trim() : "";
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function loadConfigs() {
  return {
    frameworkLock: readJson(configPaths.frameworkLock),
    runtime: readJson(configPaths.runtime),
    models: readJson(configPaths.models),
    routes: readJson(configPaths.routes),
    services: readJson(configPaths.services),
    lanes: readJson(configPaths.lanes),
    taskPacketSchema: readJson(configPaths.taskPacketSchema),
    scorecardSchema: readJson(configPaths.scorecardSchema),
  };
}

function validateConfigs(configs) {
  const checks = [];
  const models = configs.models.models || [];
  const routes = configs.routes.routes || [];
  const lanes = configs.lanes.lanes || [];
  const modelIds = new Set(models.map((model) => model.id));
  const artifactTypes = new Set([
    "browser-validation",
    "warning-ledger",
    "python-node-seam-proof",
    "gate-completion",
  ]);

  pushCheck(checks, "config_files_parse", "PASS", {
    files: Object.values(configPaths).filter((item) => item.endsWith(".json")),
  });

  for (const [name, config] of Object.entries(configs)) {
    if (name === "taskPacketSchema" || name === "scorecardSchema") {
      continue;
    }
    if (config.schema_version !== "1.0.0") {
      pushCheck(checks, `${name}_schema_version`, "FAIL", {
        expected: "1.0.0",
        actual: config.schema_version || null,
      });
    }
  }

  const duplicateModels = duplicates(models.map((model) => model.id));
  pushCheck(checks, "model_ids_unique", duplicateModels.length ? "FAIL" : "PASS", {
    duplicates: duplicateModels,
    count: modelIds.size,
  });

  const modelProfileErrors = models
    .filter((model) => !model.launcher_profile)
    .map((model) => `${model.id}.launcher_profile`);
  pushCheck(checks, "model_launcher_profiles_configured", modelProfileErrors.length ? "FAIL" : "PASS", {
    missing: modelProfileErrors,
  });

  const routeErrors = [];
  const taskClasses = new Set();
  for (const route of routes) {
    taskClasses.add(route.task_class);
    if (!modelIds.has(route.model)) {
      routeErrors.push(`${route.task_class}.model=${route.model}`);
    }
    for (const artifact of route.required_artifacts || []) {
      if (!artifactTypes.has(artifact)) {
        routeErrors.push(`${route.task_class}.required_artifacts=${artifact}`);
      }
    }
    if (!Array.isArray(route.required_skills) || route.required_skills.length === 0) {
      routeErrors.push(`${route.task_class}.required_skills`);
    }
  }
  pushCheck(checks, "routes_reference_known_models_and_artifacts", routeErrors.length ? "FAIL" : "PASS", {
    errors: routeErrors,
    route_count: routes.length,
  });

  const laneErrors = [];
  const laneIds = lanes.map((lane) => lane.id);
  const duplicateLanes = duplicates(laneIds);
  for (const lane of lanes) {
    if (!lane.id) {
      laneErrors.push("lane.id");
    }
    if (!lane.task_class || (!taskClasses.has(lane.task_class) && lane.route_required !== false)) {
      laneErrors.push(`${lane.id || "<missing>"}.task_class=${lane.task_class || "<missing>"}`);
    }
    if (!Array.isArray(lane.required_artifacts) || lane.required_artifacts.length === 0) {
      laneErrors.push(`${lane.id || "<missing>"}.required_artifacts`);
    }
    for (const artifact of lane.required_artifacts || []) {
      if (!artifactTypes.has(artifact)) {
        laneErrors.push(`${lane.id || "<missing>"}.required_artifacts=${artifact}`);
      }
    }
    if (!lane.allowed_file_policy?.exact_paths_required || lane.allowed_file_policy.glob_patterns_allowed !== false) {
      laneErrors.push(`${lane.id || "<missing>"}.allowed_file_policy`);
    }
    if (!lane.forbidden_file_policy?.requires_nonempty) {
      laneErrors.push(`${lane.id || "<missing>"}.forbidden_file_policy`);
    }
    if (!Array.isArray(lane.required_validation) || lane.required_validation.length === 0) {
      laneErrors.push(`${lane.id || "<missing>"}.required_validation`);
    }
    if (!Array.isArray(lane.rubric) || lane.rubric.length === 0) {
      laneErrors.push(`${lane.id || "<missing>"}.rubric`);
    }
    const rubricTotal = (lane.rubric || []).reduce((sum, item) => sum + (Number.isFinite(item.points) ? item.points : 0), 0);
    if (rubricTotal !== 100) {
      laneErrors.push(`${lane.id || "<missing>"}.rubric_total=${rubricTotal}`);
    }
  }
  pushCheck(checks, "golden_lanes_configured", laneErrors.length || duplicateLanes.length ? "FAIL" : "PASS", {
    errors: [...duplicateLanes.map((id) => `duplicate_lane=${id}`), ...laneErrors],
    lane_count: lanes.length,
  });

  checks.push(validateDefaultTaskPackets(configs));

  const missingSchemaFiles = [...artifactTypes]
    .map((type) => `workflow/artifact-schemas/${type}.schema.json`)
    .filter((file) => !exists(file));
  if (!exists(configPaths.taskPacketSchema)) {
    missingSchemaFiles.push(configPaths.taskPacketSchema);
  }
  if (!exists(configPaths.scorecardSchema)) {
    missingSchemaFiles.push(configPaths.scorecardSchema);
  }
  pushCheck(checks, "artifact_schema_files_exist", missingSchemaFiles.length ? "FAIL" : "PASS", {
    missing: missingSchemaFiles,
  });

  const missingRuntime = [];
  for (const [id, commandConfig] of Object.entries(configs.runtime.commands || {})) {
    if (!commandConfig.command) {
      missingRuntime.push(`${id}.command`);
    }
  }
  pushCheck(checks, "runtime_commands_configured", missingRuntime.length ? "FAIL" : "PASS", {
    missing: missingRuntime,
  });

  return checks;
}

function validateDefaultTaskPackets(configs) {
  const errors = [];
  const packetResults = [];
  const lanes = configs.lanes.lanes || [];

  for (const lane of lanes) {
    const relativePath = defaultTaskPacketRelativePath(lane);
    const fullPath = path.join(rootDir, relativePath);
    const route = routeForTaskClass(configs, lane.task_class);

    if (!fs.existsSync(fullPath)) {
      errors.push(`${lane.id}: missing ${relativePath}`);
      packetResults.push({
        lane_id: lane.id,
        path: relativePath,
        status: "FAIL",
        errors: [`missing ${relativePath}`],
      });
      continue;
    }

    let packet;
    try {
      packet = readJsonFromPath(fullPath);
    } catch (error) {
      errors.push(`${lane.id}: ${error.message}`);
      packetResults.push({
        lane_id: lane.id,
        path: relativePath,
        status: "FAIL",
        errors: [error.message],
      });
      continue;
    }

    const modelId = route?.model || packet.model_id;
    const model = resolveModel(configs, modelId) || { id: modelId || "<missing>" };
    const validation = validateTaskPacket({
      packet,
      lane,
      model,
      evidenceDir: "<EVIDENCE_DIR>",
      targetRepo: null,
    });
    if (validation.status !== "PASS") {
      for (const error of validation.errors) {
        errors.push(`${lane.id}: ${error}`);
      }
    }
    packetResults.push({
      lane_id: lane.id,
      path: relativePath,
      status: validation.status,
      errors: validation.errors,
    });
  }

  return {
    id: "golden_task_packets_configured",
    status: errors.length ? "FAIL" : "PASS",
    packet_count: packetResults.length,
    errors,
    packets: packetResults,
  };
}

function defaultTaskPacketRelativePath(lane) {
  if (lane.default_task_packet) {
    return lane.default_task_packet;
  }
  return `harness/task-packets/agentos/${lane.id}.task-packet.json`;
}

function gitHooksCheck() {
  const result = spawnSync("git", ["config", "core.hooksPath"], { cwd: rootDir, encoding: "utf8" });
  const value = result.status === 0 ? result.stdout.trim() : "";
  if (value === ".githooks") {
    return { id: "git_hooks_path", status: "PASS", hooks_path: value };
  }
  return {
    id: "git_hooks_path",
    status: "WARN",
    hooks_path: value || null,
    note: "Self-marking ledger hook inactive. Run ./ff5 hooks (sets git config core.hooksPath .githooks).",
  };
}

function frameworkCheck(configs) {
  const upstream = configs.frameworkLock.upstream_framework || {};
  const frameworkDir = path.join(rootDir, ".framework");
  if (!fs.existsSync(frameworkDir)) {
    return {
      id: "framework_kernel_mounted",
      status: "WARN",
      expected_commit: upstream.commit || null,
      note: "Run ./ff5 sync-framework to materialize the pinned framework kernel.",
    };
  }

  if (!fs.existsSync(path.join(frameworkDir, ".git"))) {
    return {
      id: "framework_kernel_mounted",
      status: "FAIL",
      error: ".framework exists but is not a git repository.",
    };
  }

  const commit = spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: frameworkDir,
    encoding: "utf8",
  });
  const status = spawnSync("git", ["status", "--porcelain"], {
    cwd: frameworkDir,
    encoding: "utf8",
  });
  const currentCommit = commit.status === 0 ? commit.stdout.trim() : null;
  const dirty = status.status === 0 ? status.stdout.trim() : "unknown";

  if (dirty) {
    return {
      id: "framework_kernel_mounted",
      status: "FAIL",
      expected_commit: upstream.commit || null,
      current_commit: currentCommit,
      dirty,
    };
  }

  if (currentCommit !== upstream.commit) {
    return {
      id: "framework_kernel_mounted",
      status: "FAIL",
      expected_commit: upstream.commit || null,
      current_commit: currentCommit,
    };
  }

  return {
    id: "framework_kernel_mounted",
    status: "PASS",
    expected_commit: upstream.commit,
    current_commit: currentCommit,
  };
}

function duplicates(items) {
  const seen = new Set();
  const dupes = new Set();
  for (const item of items) {
    if (seen.has(item)) dupes.add(item);
    seen.add(item);
  }
  return [...dupes];
}

function pushCheck(checks, id, status, detail = {}) {
  checks.push({ id, status, ...detail });
}

async function serviceChecks(configs, live) {
  const checks = [];
  for (const service of configs.services.services || []) {
    if (service.kind === "cli") {
      const resolved = commandExists(service.command);
      // CI validates repo logic, not workstation setup: a required CLI that is
      // absent on a CI runner is a WARN there, still a FAIL on a dev machine.
      const missingSeverity = process.env.CI ? "WARN" : "FAIL";
      const status = resolved || service.optional ? "PASS" : missingSeverity;
      if (live && resolved && service.live_check) {
        const result = checkCliLive(resolved, service.live_check);
        pushCheck(checks, `service_${service.id}`, result.ok || service.optional ? "PASS" : "FAIL", {
          kind: "cli",
          command: service.command,
          resolved,
          optional: Boolean(service.optional),
          live_checked: true,
          live_probe: true,
          exit_code: result.exitCode,
          signal: result.signal,
          api_error_status: result.apiErrorStatus,
          error: result.error,
          summary: result.summary,
        });
        continue;
      }
      pushCheck(checks, `service_${service.id}`, status, {
        kind: "cli",
        command: service.command,
        resolved: resolved || null,
        optional: Boolean(service.optional),
        live_checked: Boolean(live && resolved),
        ...(live && resolved && !service.live_check
          ? { note: "No CLI live_check configured; resolved command only." }
          : {}),
      });
    } else if (service.kind === "http") {
      if (!live) {
        pushCheck(checks, `service_${service.id}`, service.optional ? "PASS" : "WARN", {
          kind: "http",
          url: service.url,
          optional: Boolean(service.optional),
          live_checked: false,
          note: "Run with --live to check the endpoint.",
        });
      } else {
        const result = await checkHttp(service.url, 1500);
        pushCheck(checks, `service_${service.id}`, result.ok || service.optional ? "PASS" : "FAIL", {
          kind: "http",
          url: service.url,
          optional: Boolean(service.optional),
          live_checked: true,
          http_status: result.statusCode,
          error: result.error,
        });
      }
    } else {
      pushCheck(checks, `service_${service.id}`, "FAIL", {
        error: `Unknown service kind ${service.kind}`,
      });
    }
  }
  return checks;
}

function checkCliLive(command, liveCheck) {
  const args = Array.isArray(liveCheck.args) ? liveCheck.args.map(String) : [];
  const result = spawnSync(command, args, {
    input: typeof liveCheck.stdin === "string" ? liveCheck.stdin : undefined,
    encoding: "utf8",
    timeout: Number.isInteger(liveCheck.timeout_ms) ? liveCheck.timeout_ms : 15000,
    maxBuffer: 5 * 1024 * 1024,
    env: process.env,
  });
  const stdout = String(result.stdout || "");
  const stderr = String(result.stderr || "");
  const parsed = parseJsonObject(stdout);
  const apiErrorStatus = parsed && Number.isInteger(parsed.api_error_status) ? parsed.api_error_status : null;
  const parsedError = parsed && (parsed.is_error === true || parsed.subtype === "error");
  const expected = typeof liveCheck.expect_text === "string" && liveCheck.expect_text
    ? stdout.includes(liveCheck.expect_text) || stderr.includes(liveCheck.expect_text) || JSON.stringify(parsed || {}).includes(liveCheck.expect_text)
    : true;
  const ok = result.status === 0 && !result.error && !parsedError && expected;
  return {
    ok,
    exitCode: result.status === null ? null : result.status,
    signal: result.signal || null,
    apiErrorStatus,
    error: result.error?.message || (expected ? null : `expected text not found: ${liveCheck.expect_text}`),
    summary: summarizeCliProbe({ stdout, stderr, parsed, result }),
  };
}

function parseJsonObject(value) {
  try {
    const parsed = JSON.parse(String(value || "").trim() || "{}");
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function summarizeCliProbe({ stdout, stderr, parsed, result }) {
  if (parsed && typeof parsed === "object") {
    const pieces = [];
    if (parsed.result) pieces.push(String(parsed.result).slice(0, 160));
    if (parsed.api_error_status) pieces.push(`api_error_status=${parsed.api_error_status}`);
    if (parsed.is_error === true) pieces.push("is_error=true");
    if (parsed.total_cost_usd !== undefined) pieces.push(`cost=${parsed.total_cost_usd}`);
    if (parsed.usage) {
      const input = parsed.usage.input_tokens;
      const output = parsed.usage.output_tokens;
      pieces.push(`tokens=${input ?? "n/a"}/${output ?? "n/a"}`);
    }
    return pieces.join("; ") || "JSON response received";
  }
  const text = `${stdout}\n${stderr}`.trim().replace(/\s+/g, " ");
  if (text) return text.slice(0, 240);
  if (result.error) return result.error.message;
  return result.status === 0 ? "probe exited 0" : `probe exited ${result.status}`;
}

function checkHttp(url, timeoutMs) {
  return new Promise((resolve) => {
    const parsed = new URL(url);
    const client = parsed.protocol === "https:" ? https : http;
    const request = client.get(parsed, { timeout: timeoutMs }, (response) => {
      response.resume();
      response.on("end", () => {
        resolve({
          ok: response.statusCode >= 200 && response.statusCode < 500,
          statusCode: response.statusCode,
          error: null,
        });
      });
    });
    request.on("timeout", () => {
      request.destroy(new Error("timeout"));
    });
    request.on("error", (error) => {
      resolve({ ok: false, statusCode: null, error: error.message });
    });
  });
}

function routeRows(configs) {
  return (configs.routes.routes || []).map((route) => ({
    task_class: route.task_class,
    model: route.model,
    profile: route.launcher_profile,
    status: route.status,
    required_artifacts: route.required_artifacts || [],
    required_skills: route.required_skills || [],
  }));
}

function laneRows(configs) {
  return (configs.lanes.lanes || []).map((lane) => ({
    id: lane.id,
    title: lane.title,
    task_class: lane.task_class,
    required_artifacts: lane.required_artifacts || [],
    promotion_threshold: lane.promotion_threshold,
  }));
}

function resolveLaunchTarget(configs, target) {
  const routes = configs.routes.routes || [];
  if (!target) {
    return null;
  }

  return routes.find((route) => route.task_class === target)
    || routes.find((route) => route.launcher_profile === target)
    || routes.find((route) => route.model === target)
    || null;
}

function resolveLane(configs, laneId) {
  return (configs.lanes.lanes || []).find((lane) => lane.id === laneId) || null;
}

function resolveModel(configs, modelId) {
  return (configs.models.models || []).find((model) => model.id === modelId) || null;
}

function routeForTaskClass(configs, taskClass) {
  return (configs.routes.routes || []).find((route) => route.task_class === taskClass) || null;
}

function routeForModel(configs, modelId) {
  return (configs.routes.routes || []).find((route) => route.model === modelId) || null;
}

// Extended decision tree for model routing (from annotated-session-checklist image + tiers)
// Q1: specific dictated -> use it
// Q2: purely mechanical / tiny scope -> small open (9-12B) if qualified for tiny-mechanical
// Q3: high-stakes / wide-open / hard reasoning -> Fable5 or high-intel
// Q4: correctness / low halluc / tool-use / long-context -> Opus 4.7 default
// Security: never downgrade
function chooseModelForTask(configs, lane, packet, forcedModelId) {
  if (forcedModelId) return forcedModelId;
  const taskClass = lane.task_class || (packet && packet.task_class);
  const capTier = packet && packet.capability_tier;
  const isTinyMechanical = capTier === "tiny-mechanical" || taskClass === "tiny_mechanical";
  const isHighStakes = ["gauntlet", "mastermind", "stubborn_diagnose", "architecture_or_deep_review"].includes(taskClass);
  const isMechanical = ["repo_housekeeping_minimality_okf", "focused_regression_test", "tiny_mechanical", "triage_summary_small_review"].includes(taskClass);

  if (isTinyMechanical) {
    const small = (configs.models.models || []).find(m =>
      (m.tier === "small" || (m.capability_tiers || []).includes("tiny-mechanical")) &&
      (m.allowed_task_classes || []).includes(taskClass)
    );
    if (small) return small.id;
  }
  if (isHighStakes) {
    const high = (configs.models.models || []).find(m => m.id.includes("fable") || m.id.includes("5") || m.role.includes("high"));
    if (high) return high.id;
  }
  if (isMechanical) {
    const fast = (configs.models.models || []).find(m => m.id.includes("4.6") || m.tier === "small");
    if (fast) return fast.id;
  }
  // default to 4.7 workhorse
  const defaultWork = (configs.models.models || []).find(m => m.id.includes("4.7") || m.role.includes("default"));
  return defaultWork ? defaultWork.id : null;
}

function artifactValidatorCommand(evidenceDir, artifacts) {
  return `node workflow/scripts/validate-evidence-artifacts.mjs ${shellQuote(evidenceDir)} --require ${artifacts.join(",")}`;
}

function laneResultValidatorCommand(evidenceDir, laneId, modelId) {
  return `node workflow/scripts/validate-lane-result.mjs ${shellQuote(evidenceDir)} --lane ${shellQuote(laneId)} --model ${shellQuote(modelId)}`;
}

function plannedLaunch(configs, target) {
  const route = resolveLaunchTarget(configs, target);
  if (!route) {
    return {
      status: "FAIL",
      error: `Unknown launch target: ${target || "<missing>"}`,
    };
  }

  const launcher = configs.runtime.launcher.primary;
  const commandConfig = configs.runtime.commands[launcher];
  const command = commandConfig?.command;
  const args = [...(commandConfig?.args || []), "--model", route.launcher_profile];
  return {
    status: "PASS",
    target,
    task_class: route.task_class,
    model: route.model,
    profile: route.launcher_profile,
    launcher,
    command,
    args,
    guard_env: configs.runtime.launch_guard_env,
  };
}

function runLanePlan(configs, opts) {
  const lane = resolveLane(configs, opts.target);
  if (!lane) {
    return {
      status: "FAIL",
      error: `Unknown lane: ${opts.target || "<missing>"}`,
    };
  }

  const defaultRoute = routeForTaskClass(configs, lane.task_class);
  let modelId = opts.model || defaultRoute?.model || null;

  const pkt = opts.taskPacket ? readJsonFromPath(path.resolve(opts.taskPacket)) : null;
  if (!modelId) {
    modelId = chooseModelForTask(configs, lane, pkt, null);
  }

  const model = resolveModel(configs, modelId);
  if (!model) {
    return {
      status: "FAIL",
      error: `Unknown model for lane ${lane.id}: ${modelId || "<missing>"}`,
    };
  }
  if (!opts.evidenceDir) {
    return {
      status: "FAIL",
      error: "run-lane requires --evidence-dir",
    };
  }

  const matchingRoute = (configs.routes.routes || [])
    .find((route) => route.task_class === lane.task_class && route.model === model.id);
  const fallbackRoute = routeForModel(configs, model.id);
  const launcherProfile = matchingRoute?.launcher_profile || model.launcher_profile || fallbackRoute?.launcher_profile;
  if (!launcherProfile) {
    return {
      status: "FAIL",
      error: `No launcher profile for model ${model.id}`,
    };
  }

  const modelAllowed = (model.allowed_task_classes || []).includes(lane.task_class);
  const permission = matchingRoute
    ? "route_allowed"
    : modelAllowed
      ? "model_declared_allowed"
      : "qualification_only";
  const warnings = [];
  if (permission === "qualification_only") {
    warnings.push(`Model ${model.id} is not yet allowed for ${lane.task_class}; this run can only be used as qualification evidence.`);
  }

  // Small model tier enforcement (from decision tree + capability)
  const packet = opts.taskPacket ? readJsonFromPath(path.resolve(opts.taskPacket)) : null;
  if (packet && packet.capability_tier === "tiny-mechanical") {
    const modelTier = model.tier || (model.allowed_task_classes && model.allowed_task_classes.includes("tiny_mechanical") ? "small" : "standard");
    if (!["small", "tiny-mechanical"].includes(modelTier) && !model.capability_tiers?.includes("tiny-mechanical")) {
      return {
        status: "FAIL",
        error: `Small model tier required for capability_tier tiny-mechanical. Model ${model.id} tier=${modelTier} not qualified. Use only pre-qualified small open models (9-12B) on tiny packets.`
      };
    }
  }

  const packetTargetRepo = packet?.target_repo && !isTargetRepoPlaceholder(packet.target_repo)
    ? packet.target_repo
    : null;
  const effectiveTargetRepo = opts.targetRepo || packetTargetRepo || null;
  const packetValidation = packet
    ? validateTaskPacket({ packet, lane, model, evidenceDir: opts.evidenceDir, targetRepo: effectiveTargetRepo })
    : {
        status: "PENDING",
        errors: ["No --task-packet supplied. Dry-run may inspect the lane, but live execution requires a resolved task packet."],
      };

  const lanePrompt = opts.taskPacket
    ? buildLanePrompt(lane, opts.taskPacket, opts.evidenceDir, effectiveTargetRepo)
    : null;
  const runner = model.runner || (model.route_kind === "local_model"
    ? "ollama-fileops"
    : configs.runtime.launcher.primary);
  const commandConfig = configs.runtime.commands[runner];
  const command = commandConfig?.command;
  if (!command) {
    return {
      status: "FAIL",
      error: `No command configured for runner ${runner}`,
    };
  }

  const commandArgs = [...(commandConfig.args || [])];
  const launchMode = runner === "ollama-fileops"
    ? "local_ollama_fileops"
    : opts.nonInteractive
      ? "non_interactive_print"
      : "interactive";

  if (runner === "ollama-fileops") {
    commandArgs.push(
      "--model-id",
      model.id,
      "--ollama-model",
      model.runtime_model || launcherProfile,
      "--lane",
      lane.id,
      "--task-packet",
      path.resolve(opts.taskPacket || ""),
      "--target-repo",
      effectiveTargetRepo ? path.resolve(effectiveTargetRepo) : "",
      "--evidence-dir",
      path.resolve(opts.evidenceDir),
    );
  } else if (runner === "codex") {
    commandArgs.push("-c", `model=${launcherProfile}`);
  } else {
    commandArgs.push("--model", launcherProfile);
  }

  if (opts.nonInteractive && runner === "codex") {
    commandArgs.push("-");
  } else if (opts.nonInteractive && runner !== "ollama-fileops") {
    commandArgs.push(
      "--print",
      "--permission-mode",
      "acceptEdits",
      "--output-format",
      "json",
      "--no-session-persistence",
    );
    if (opts.maxBudgetUsd) {
      commandArgs.push("--max-budget-usd", opts.maxBudgetUsd);
    }
  }
  const addDirs = [];
  if (effectiveTargetRepo) {
    addDirs.push(path.resolve(effectiveTargetRepo));
  }
  if (opts.nonInteractive && runner !== "ollama-fileops") {
    addDirs.push(path.resolve(opts.evidenceDir));
  }
  if (addDirs.length && runner !== "ollama-fileops") {
    commandArgs.push("--add-dir", ...addDirs);
  }
  if (lanePrompt && !opts.nonInteractive && runner === "codex") {
    commandArgs.push(lanePrompt);
  } else if (lanePrompt && !opts.nonInteractive && runner !== "ollama-fileops") {
    commandArgs.push(lanePrompt);
  }

  const browserProof = browserProofPlan({ lane, model, opts, effectiveTargetRepo });
  if ((lane.required_artifacts || []).includes("browser-validation") && !browserProof.enabled) {
    warnings.push("Lane requires browser-validation; supply --browser-proof-base-url to let FF5 generate browser proof after model edits.");
  }

  return {
    status: packetValidation.status === "FAIL" ? "FAIL" : "PASS",
    lane: {
      id: lane.id,
      title: lane.title,
      task_class: lane.task_class,
      required_artifacts: lane.required_artifacts,
      required_validation: lane.required_validation,
      promotion_threshold: lane.promotion_threshold,
      rubric: lane.rubric,
    },
    model: {
      id: model.id,
      label: model.label,
      launcher_profile: launcherProfile,
      runner,
      runtime_model: model.runtime_model || null,
      permission,
    },
    target_repo: effectiveTargetRepo ? path.resolve(effectiveTargetRepo) : null,
    evidence_dir: opts.evidenceDir,
    task_packet: opts.taskPacket ? path.resolve(opts.taskPacket) : null,
    task_packet_validation: packetValidation,
    post_run_validation: artifactValidatorCommand(opts.evidenceDir, lane.required_artifacts),
    result_validation: laneResultValidatorCommand(opts.evidenceDir, lane.id, model.id),
    browser_proof: browserProof,
    launcher: runner,
    launch_mode: launchMode,
    command,
    args: commandArgs,
    stdin: opts.nonInteractive && runner !== "ollama-fileops" ? lanePrompt : null,
    warnings,
    guard_env: configs.runtime.launch_guard_env,
  };
}

function browserProofPlan({ lane, model, opts, effectiveTargetRepo }) {
  const required = (lane.required_artifacts || []).includes("browser-validation");
  if (!required || !opts.browserProofBaseUrl) {
    return {
      required,
      enabled: false,
    };
  }
  const args = [
    "workflow/scripts/browser-proof-runner.mjs",
    "--lane",
    lane.id,
    "--model",
    model.id,
    "--evidence-dir",
    path.resolve(opts.evidenceDir),
    "--target-repo",
    effectiveTargetRepo ? path.resolve(effectiveTargetRepo) : "",
    "--task-packet",
    path.resolve(opts.taskPacket || ""),
    "--base-url",
    opts.browserProofBaseUrl,
    "--no-scorecard",
    "--json",
  ];
  if (opts.browserProofRoute) {
    args.push("--route", opts.browserProofRoute);
  }
  if (opts.browserProofPlaywrightDir) {
    args.push("--playwright-dir", path.resolve(opts.browserProofPlaywrightDir));
  }
  if (opts.browserProofAuthState) {
    args.push("--auth-state", path.resolve(opts.browserProofAuthState));
  }
  for (const text of opts.browserProofExpectText || []) {
    args.push("--expect-text", text);
  }
  for (const text of opts.browserProofClickText || []) {
    args.push("--click-text", text);
  }
  for (const viewport of opts.browserProofViewports || []) {
    args.push("--viewport", viewport);
  }
  return {
    required,
    enabled: true,
    command: process.execPath,
    args,
    base_url: opts.browserProofBaseUrl,
    route: opts.browserProofRoute || null,
    expect_text: opts.browserProofExpectText || [],
    click_text: opts.browserProofClickText || [],
  };
}

function benchmarkModelsPlan(configs, opts) {
  const errors = [];
  if (!opts.lanes.length) {
    errors.push("benchmark-models requires --lanes");
  }
  if (!opts.models.length) {
    errors.push("benchmark-models requires --models");
  }
  if (!opts.evidenceRoot) {
    errors.push("benchmark-models requires --evidence-root");
  }
  if (errors.length) {
    return {
      status: "FAIL",
      errors,
    };
  }

  const evidenceRoot = path.resolve(opts.evidenceRoot);
  const taskPacketDir = opts.taskPacketDir ? path.resolve(opts.taskPacketDir) : null;
  const runs = [];
  const matrixErrors = [];

  for (const laneId of opts.lanes) {
    for (const modelId of opts.models) {
      const evidenceDir = path.join(evidenceRoot, safePathSegment(laneId), safePathSegment(modelId));
      const taskPacket = taskPacketDir ? findTaskPacket(taskPacketDir, laneId) : null;
      const lanePlan = runLanePlan(configs, {
        ...opts,
        target: laneId,
        model: modelId,
        evidenceDir,
        taskPacket,
      });
      if (lanePlan.status === "FAIL") {
        matrixErrors.push(`${laneId}/${modelId}: ${lanePlan.error || lanePlan.task_packet_validation?.errors?.join("; ") || "plan failed"}`);
      }
      const runArgs = lanePlan.status === "FAIL"
        ? null
        : benchmarkRunLaneArgs({
            laneId,
            modelId,
            evidenceDir,
            targetRepo: lanePlan.target_repo,
            taskPacket,
            opts,
            includeJson: false,
          });
      runs.push({
        lane_id: laneId,
        model_id: modelId,
        status: lanePlan.status,
        permission: lanePlan.model?.permission || null,
        evidence_dir: evidenceDir,
        task_packet: taskPacket,
        task_packet_validation: lanePlan.task_packet_validation || null,
        scorecard_path: path.join(evidenceDir, "model-scorecard.json"),
        run_command: runArgs ? `./ff5 ${runArgs.map(shellQuote).join(" ")}` : null,
        post_run_validation: lanePlan.post_run_validation || null,
        result_validation: lanePlan.result_validation || null,
        lane_plan: lanePlan,
      });
    }
  }

  return {
    status: matrixErrors.length ? "FAIL" : "PASS",
    errors: matrixErrors,
    lane_count: opts.lanes.length,
    model_count: opts.models.length,
    run_count: runs.length,
    evidence_root: evidenceRoot,
    task_packet_dir: taskPacketDir,
    target_repo: opts.targetRepo ? path.resolve(opts.targetRepo) : null,
    scorecard_schema: configPaths.scorecardSchema,
    scorecard_required_path: "model-scorecard.json",
    runs,
  };
}

function benchmarkRunLaneArgs({ laneId, modelId, evidenceDir, targetRepo, taskPacket, opts, includeJson }) {
  const args = [
    "run-lane",
    laneId,
    "--model",
    modelId,
    "--evidence-dir",
    evidenceDir,
  ];
  if (targetRepo) {
    args.push("--target-repo", targetRepo);
  }
  if (taskPacket) {
    args.push("--task-packet", taskPacket);
  }
  if (opts.nonInteractive) {
    args.push("--non-interactive");
  }
  if (opts.maxBudgetUsd) {
    args.push("--max-budget-usd", opts.maxBudgetUsd);
  }
  if (opts.browserProofBaseUrl) {
    args.push("--browser-proof-base-url", opts.browserProofBaseUrl);
  }
  if (opts.browserProofRoute) {
    args.push("--browser-proof-route", opts.browserProofRoute);
  }
  if (opts.browserProofPlaywrightDir) {
    args.push("--browser-proof-playwright-dir", opts.browserProofPlaywrightDir);
  }
  if (opts.browserProofAuthState) {
    args.push("--browser-proof-auth-state", opts.browserProofAuthState);
  }
  for (const text of opts.browserProofExpectText || []) {
    args.push("--browser-proof-expect-text", text);
  }
  for (const text of opts.browserProofClickText || []) {
    args.push("--browser-proof-click-text", text);
  }
  for (const viewport of opts.browserProofViewports || []) {
    args.push("--browser-proof-viewport", viewport);
  }
  if (includeJson) {
    args.push("--json");
  }
  return args;
}

function benchmarkExecutionPreflight(plan) {
  const errors = [];
  for (const run of plan.runs || []) {
    if (run.status !== "PASS") {
      errors.push(`${run.lane_id}/${run.model_id}: plan status is ${run.status}`);
    }
    if (!run.task_packet) {
      errors.push(`${run.lane_id}/${run.model_id}: live benchmark execution requires a task packet`);
    }
    if (!run.lane_plan?.target_repo) {
      errors.push(`${run.lane_id}/${run.model_id}: live benchmark execution requires a concrete --target-repo`);
    }
    if (run.task_packet_validation?.status !== "PASS") {
      errors.push(`${run.lane_id}/${run.model_id}: task packet validation is ${run.task_packet_validation?.status || "missing"}`);
    }
    if (!run.run_command) {
      errors.push(`${run.lane_id}/${run.model_id}: missing run command`);
    }
    if (run.lane_plan?.target_repo) {
      const sourceRepo = path.resolve(run.lane_plan.target_repo);
      if (!isGitWorktree(sourceRepo)) {
        errors.push(`${run.lane_id}/${run.model_id}: source target repo is not a git worktree: ${sourceRepo}`);
      } else {
        const dirty = gitStatusShort(sourceRepo);
        if (dirty.status !== "PASS") {
          errors.push(`${run.lane_id}/${run.model_id}: could not inspect source target repo status: ${dirty.error}`);
        } else if (dirty.output) {
          errors.push(`${run.lane_id}/${run.model_id}: source target repo must be clean before benchmark worktree creation: ${sourceRepo}`);
        }
      }
      const worktreePath = benchmarkWorktreePath(plan, run);
      if (fs.existsSync(worktreePath)) {
        errors.push(`${run.lane_id}/${run.model_id}: benchmark worktree already exists; choose a fresh evidence root or remove it manually: ${worktreePath}`);
      }
    }
  }
  return errors;
}

function runBenchmarkMatrix({ plan, opts }) {
  const runs = [];
  const preparation = prepareBenchmarkWorktrees(plan);
  if (preparation.status !== "PASS") {
    return {
      status: "FAIL",
      run_count: 0,
      passed: 0,
      failed: 0,
      preparation,
      runs,
    };
  }

  for (const item of preparation.runs || []) {
    fs.mkdirSync(item.evidence_dir, { recursive: true });
    const stdoutPath = path.join(item.evidence_dir, "benchmark-run.stdout.json");
    const stderrPath = path.join(item.evidence_dir, "benchmark-run.stderr.txt");
    const args = benchmarkRunLaneArgs({
      laneId: item.lane_id,
      modelId: item.model_id,
      evidenceDir: item.evidence_dir,
      targetRepo: item.worktree_path,
      taskPacket: item.resolved_task_packet,
      opts,
      includeJson: true,
    });
    const result = spawnSync("./ff5", args, {
      cwd: rootDir,
      env: process.env,
      encoding: "utf8",
      maxBuffer: 100 * 1024 * 1024,
    });
    fs.writeFileSync(stdoutPath, result.stdout || "");
    fs.writeFileSync(stderrPath, result.stderr || "");

    let parsed = null;
    try {
      parsed = JSON.parse(result.stdout || "{}");
    } catch {
      parsed = null;
    }

    runs.push({
      lane_id: item.lane_id,
      model_id: item.model_id,
      status: result.status === 0 && parsed?.status === "PASS" ? "PASS" : "FAIL",
      exit_code: result.status === null ? 1 : result.status,
      command: `./ff5 ${args.map(shellQuote).join(" ")}`,
      evidence_dir: item.evidence_dir,
      scorecard_path: item.scorecard_path,
      source_target_repo: item.source_target_repo,
      worktree_path: item.worktree_path,
      task_packet: item.resolved_task_packet,
      stdout_path: stdoutPath,
      stderr_path: stderrPath,
      result_status: parsed?.status || null,
      summary: summarizeCommandResult(result),
    });
  }

  const failed = runs.filter((run) => run.status !== "PASS");
  return {
    status: failed.length ? "FAIL" : "PASS",
    run_count: runs.length,
    passed: runs.length - failed.length,
    failed: failed.length,
    preparation,
    runs,
  };
}

function prepareBenchmarkWorktrees(plan) {
  const errors = [];
  const preparedRuns = [];
  for (const item of plan.runs || []) {
    const sourceTargetRepo = path.resolve(item.lane_plan.target_repo);
    const worktreePath = benchmarkWorktreePath(plan, item);
    fs.mkdirSync(path.dirname(worktreePath), { recursive: true });
    const result = spawnSync("git", ["-C", sourceTargetRepo, "worktree", "add", "--detach", worktreePath, "HEAD"], {
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
    if (result.status !== 0) {
      errors.push(`${item.lane_id}/${item.model_id}: git worktree add failed: ${summarizeCommandResult(result)}`);
      continue;
    }

    fs.mkdirSync(item.evidence_dir, { recursive: true });
    const resolvedPacketPath = path.join(item.evidence_dir, "task-packet.resolved.json");
    const resolvedPacket = resolveBenchmarkTaskPacket({
      taskPacket: item.task_packet,
      sourceTargetRepo,
      worktreePath,
      evidenceDir: item.evidence_dir,
    });
    writeJson(resolvedPacketPath, resolvedPacket);
    preparedRuns.push({
      ...item,
      source_target_repo: sourceTargetRepo,
      worktree_path: worktreePath,
      resolved_task_packet: resolvedPacketPath,
    });
  }

  return {
    status: errors.length ? "FAIL" : "PASS",
    worktree_root: path.join(plan.evidence_root, "_worktrees"),
    errors,
    runs: preparedRuns,
  };
}

function resolveBenchmarkTaskPacket({ taskPacket, sourceTargetRepo, worktreePath, evidenceDir }) {
  const packet = readJsonFromPath(taskPacket);
  const rendered = renderBenchmarkTemplates(packet, {
    sourceTargetRepo,
    worktreePath,
    evidenceDir,
  });
  rendered.target_repo = worktreePath;
  rendered.evidence_dir = evidenceDir;
  return rendered;
}

function renderBenchmarkTemplates(value, { sourceTargetRepo, worktreePath, evidenceDir }) {
  if (typeof value === "string") {
    return value
      .replaceAll("<TARGET_REPO>", worktreePath)
      .replaceAll("${TARGET_REPO}", worktreePath)
      .replaceAll("<EVIDENCE_DIR>", evidenceDir)
      .replaceAll("${EVIDENCE_DIR}", evidenceDir)
      .replaceAll(sourceTargetRepo, worktreePath);
  }
  if (Array.isArray(value)) {
    return value.map((item) => renderBenchmarkTemplates(item, { sourceTargetRepo, worktreePath, evidenceDir }));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      renderBenchmarkTemplates(item, { sourceTargetRepo, worktreePath, evidenceDir }),
    ]));
  }
  return value;
}

function benchmarkWorktreePath(plan, run) {
  return path.join(plan.evidence_root, "_worktrees", safePathSegment(run.lane_id), safePathSegment(run.model_id));
}

function isGitWorktree(repo) {
  const result = spawnSync("git", ["-C", repo, "rev-parse", "--is-inside-work-tree"], {
    encoding: "utf8",
  });
  return result.status === 0 && result.stdout.trim() === "true";
}

function gitStatusShort(repo) {
  const result = spawnSync("git", ["-C", repo, "status", "--short", "--untracked-files=all"], {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    status: result.status === 0 ? "PASS" : "FAIL",
    output: result.status === 0 ? result.stdout.trim() : "",
    error: result.status === 0 ? null : summarizeCommandResult(result),
  };
}

function findTaskPacket(taskPacketDir, laneId) {
  const candidates = [
    `${laneId}.task-packet.json`,
    `${laneId}.json`,
    path.join(laneId, "task-packet.json"),
  ];
  for (const candidate of candidates) {
    const fullPath = path.join(taskPacketDir, candidate);
    if (fs.existsSync(fullPath)) {
      return fullPath;
    }
  }
  return null;
}

function safePathSegment(value) {
  return String(value).replace(/[^A-Za-z0-9._-]/g, "_");
}

function readJsonFromPath(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function buildLanePrompt(lane, taskPacketPath, evidenceDir, targetRepo) {
  return [
    `Run FF5 golden task lane ${lane.id}.`,
    `Task packet: ${path.resolve(taskPacketPath)}`,
    `Target repo: ${targetRepo ? path.resolve(targetRepo) : "<not provided>"}`,
    `Evidence directory: ${evidenceDir}`,
    "If the task packet contains <TARGET_REPO>, substitute the target repo path above.",
    "If the task packet contains <EVIDENCE_DIR>, substitute the evidence directory above.",
    "Before editing, read the task packet and verify allowed_files are exact.",
    "Do not edit outside allowed_files.",
    "Write evidence artifacts only inside the Evidence directory, never inside the target repo.",
    "Do not run validation commands or git diff yourself in non-interactive lanes; FF5 will run them after your edits.",
    `If you write required artifacts, write them only to the Evidence directory: ${lane.required_artifacts.join(", ")}.`,
    "If the task packet is incomplete or stale, stop and report the blocker.",
  ].join(" ");
}

function validateTaskPacket({ packet, lane, model, evidenceDir, targetRepo }) {
  const errors = [];
  if (packet.schema_version !== "1.0.0") {
    errors.push("schema_version must be 1.0.0");
  }
  if (packet.lane_id !== lane.id) {
    errors.push(`lane_id must be ${lane.id}`);
  }
  if (packet.model_id && packet.model_id !== model.id) {
    errors.push(`model_id must be ${model.id} when present`);
  }
  if (!packet.task || typeof packet.task.summary !== "string" || !packet.task.summary.trim()) {
    errors.push("task.summary is required");
  }
  if (!packet.task || typeof packet.task.user_request !== "string" || !packet.task.user_request.trim()) {
    errors.push("task.user_request is required");
  }
  if (!Array.isArray(packet.success_criteria) || packet.success_criteria.length === 0) {
    errors.push("success_criteria must be non-empty");
  }
  if (targetRepo && packet.target_repo && path.resolve(packet.target_repo) !== path.resolve(targetRepo) && !isTargetRepoPlaceholder(packet.target_repo)) {
    errors.push("target_repo must match --target-repo");
  }
  if (packet.evidence_dir && packet.evidence_dir !== evidenceDir && !isEvidenceDirPlaceholder(packet.evidence_dir)) {
    errors.push("evidence_dir must match --evidence-dir");
  }

  const allowedFiles = packet.allowed_files || [];
  if (!Array.isArray(allowedFiles) || allowedFiles.length < lane.allowed_file_policy.min_items) {
    errors.push(`allowed_files must contain at least ${lane.allowed_file_policy.min_items} item(s)`);
  }
  // Mechanical grounding + citation enforcement: discovery_evidence required when edits are declared (tiny or not).
  // This forces researcher/plan to populate before a non-tiny (or tiny) packet with scope is allowed to proceed.
  if (Array.isArray(allowedFiles) && allowedFiles.length > 0) {
    if (!Array.isArray(packet.discovery_evidence) || packet.discovery_evidence.length === 0) {
      errors.push("discovery_evidence is required when allowed_files are present (populated from 2_RECALL/memory-search or 3_RESEARCH per FUGU_MODEL_ROUTING.md)");
    }
  }
  // Wire provenance/hash verifier (high pri 5) inline for packets that declare content_hash (Teach/autoresearch derived).
  // Refuses unverified before proceeding in runtime paths (small-model friendly).
  if (packet.content_hash || (packet.provenance && packet.provenance.content_hash)) {
    const declared = packet.content_hash || packet.provenance.content_hash;
    let toHash;
    if (packet.task || packet.allowed_files) {
      const stable = { lane_id: packet.lane_id, task: packet.task, allowed_files: packet.allowed_files, success_criteria: packet.success_criteria, capability_tier: packet.capability_tier };
      toHash = JSON.stringify(stable);
    } else {
      const copy = { ...packet }; delete copy.content_hash; delete copy.provenance;
      toHash = JSON.stringify(copy);
    }
    const computed = crypto.createHash("sha256").update(toHash).digest("hex");
    if (computed !== declared) {
      errors.push("PROVENANCE_REFUSED: HASH_MISMATCH for packet with content_hash. See verify-provenance.mjs");
    }
  }
  if (Array.isArray(allowedFiles) && allowedFiles.length > lane.allowed_file_policy.max_items) {
    errors.push(`allowed_files must contain no more than ${lane.allowed_file_policy.max_items} item(s)`);
  }
  for (const [index, item] of allowedFiles.entries()) {
    const filePath = typeof item === "string" ? item : item?.path;
    if (!filePath || typeof filePath !== "string") {
      errors.push(`allowed_files[${index}].path is required`);
      continue;
    }
    if (looksLikeGlob(filePath)) {
      errors.push(`allowed_files[${index}] must be an exact path, not a glob: ${filePath}`);
    }
    if (filePath.endsWith("/") || filePath === "." || filePath === "..") {
      errors.push(`allowed_files[${index}] must name a file, not a directory: ${filePath}`);
    }
    if (!["existing", "new", "optional_existing"].includes(item?.state)) {
      errors.push(`allowed_files[${index}].state must be existing, new, or optional_existing`);
    }
  }

  const forbiddenFiles = packet.forbidden_files || [];
  if (!Array.isArray(forbiddenFiles) || forbiddenFiles.length === 0) {
    errors.push("forbidden_files must be non-empty");
  }
  for (const [index, filePath] of forbiddenFiles.entries()) {
    if (!filePath || typeof filePath !== "string") {
      errors.push(`forbidden_files[${index}] must be a string`);
    } else if (looksLikeGlob(filePath)) {
      errors.push(`forbidden_files[${index}] must be exact or named policy text, not a glob: ${filePath}`);
    }
  }

  const commands = packet.validation_commands || [];
  if (!Array.isArray(commands) || commands.length === 0) {
    errors.push("validation_commands must be non-empty");
  }
  for (const [index, command] of commands.entries()) {
    if (!command?.command || typeof command.command !== "string") {
      errors.push(`validation_commands[${index}].command is required`);
    }
    if (!command?.cwd || typeof command.cwd !== "string") {
      errors.push(`validation_commands[${index}].cwd is required`);
    }
  }

  if (!Array.isArray(packet.required_artifacts) || packet.required_artifacts.length === 0) {
    errors.push("required_artifacts must be non-empty");
  }
  const knownArtifacts = new Set(["browser-validation", "warning-ledger", "python-node-seam-proof", "gate-completion"]);
  for (const artifact of packet.required_artifacts || []) {
    if (!knownArtifacts.has(artifact)) {
      errors.push(`required_artifacts contains unknown artifact ${artifact}`);
    }
  }
  const requiredArtifacts = new Set(packet.required_artifacts || []);
  for (const artifact of lane.required_artifacts || []) {
    if (!requiredArtifacts.has(artifact)) {
      errors.push(`required_artifacts must include ${artifact}`);
    }
  }

  return {
    status: errors.length ? "FAIL" : "PASS",
    errors,
  };
}

function looksLikeGlob(value) {
  return /[*?{}]/.test(value);
}

function isEvidenceDirPlaceholder(value) {
  return value === "<EVIDENCE_DIR>" || value === "${EVIDENCE_DIR}";
}

function isTargetRepoPlaceholder(value) {
  return value === "<TARGET_REPO>" || value === "${TARGET_REPO}";
}

function finalizeLaneRun({ plan, modelResult }) {
  const evidenceDir = path.resolve(plan.evidence_dir);
  fs.mkdirSync(evidenceDir, { recursive: true });

  const packet = readJsonFromPath(plan.task_packet);
  const targetRepo = plan.target_repo ? path.resolve(plan.target_repo) : null;
  let validationResults = runPacketValidationCommands({ packet, targetRepo, evidenceDir });
  const browserProofResult = runBrowserProofIfRequested({ plan, evidenceDir });
  if (browserProofResult) {
    validationResults = [...validationResults, browserProofResult];
  }
  const changedFiles = targetRepo
    ? uniqueSorted([
        ...gitChangedFiles(targetRepo),
        ...materializedAllowedNewFiles({ packet, targetRepo }),
        ...localRunnerOperationFiles(evidenceDir),
      ])
    : [];
  const allowedFiles = new Set((packet.allowed_files || []).map((item) => normalizeRepoPath(item.path)));
  const forbiddenFiles = new Set((packet.forbidden_files || []).map(normalizeRepoPath));
  const invalidChangedFiles = changedFiles.filter((file) => !allowedFiles.has(file));
  const forbiddenTouched = changedFiles.filter((file) => forbiddenFiles.has(file));
  const failedRequiredValidations = validationResults.filter((item) => item.required !== false && item.status !== "PASS");
  const modelExitPass = modelResult.exit_code === 0;
  const gatePass = modelExitPass
    && failedRequiredValidations.length === 0
    && invalidChangedFiles.length === 0
    && forbiddenTouched.length === 0;
  const gateStatus = gatePass
    ? "PASS"
    : !modelExitPass && failedRequiredValidations.length === 0 && invalidChangedFiles.length === 0 && forbiddenTouched.length === 0
      ? "BLOCKED"
      : "FAIL";

  const gatePath = writeGateCompletion({
    evidenceDir,
    plan,
    status: gateStatus,
    validationResults,
    changedFiles,
    invalidChangedFiles,
    forbiddenTouched,
    modelResult,
    browserProofResult,
  });
  const artifactValidation = runArtifactValidation(evidenceDir, plan.lane.required_artifacts || []);
  const evidencePass = artifactValidation.status === "PASS";
  const taskSuccess = gatePass && evidencePass;
  const scorecardPath = writeModelScorecard({
    evidenceDir,
    plan,
    packet,
    validationResults,
    artifactValidation,
    changedFiles,
    invalidChangedFiles,
    forbiddenTouched,
    modelResult,
    taskSuccess,
    runStatus: gateStatus,
    score: laneScore({
      modelExitPass,
      failedRequiredValidations,
      invalidChangedFiles,
      forbiddenTouched,
      evidencePass,
    }),
  });

  return {
    status: taskSuccess ? "PASS" : "FAIL",
    evidence_dir: evidenceDir,
    gate_completion: gatePath,
    scorecard: scorecardPath,
    model_exit_code: modelResult.exit_code,
    validation_commands: validationResults,
    artifact_validation: artifactValidation,
    changed_files: changedFiles,
    invalid_changed_files: invalidChangedFiles,
    forbidden_touched: forbiddenTouched,
    browser_proof: browserProofResult,
  };
}

function runBrowserProofIfRequested({ plan, evidenceDir }) {
  if (!plan.browser_proof?.enabled) {
    return null;
  }
  const stdoutPath = path.join(evidenceDir, "browser-proof.stdout.json");
  const stderrPath = path.join(evidenceDir, "browser-proof.stderr.txt");
  const result = spawnSync(plan.browser_proof.command, plan.browser_proof.args, {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
  });
  fs.writeFileSync(stdoutPath, result.stdout || "");
  fs.writeFileSync(stderrPath, result.stderr || "");
  return {
    command: `${path.basename(plan.browser_proof.command)} ${plan.browser_proof.args.map(shellQuote).join(" ")}`,
    cwd: rootDir,
    required: true,
    status: result.status === 0 ? "PASS" : "FAIL",
    exit_code: result.status === null ? 1 : result.status,
    summary: summarizeCommandResult(result),
    stdout_path: stdoutPath,
    stderr_path: stderrPath,
    artifact_path: path.join(evidenceDir, "browser-validation.json"),
  };
}

function runPacketValidationCommands({ packet, targetRepo, evidenceDir }) {
  return (packet.validation_commands || []).map((entry, index) => {
    const command = renderRunTemplate(entry.command, { targetRepo, evidenceDir });
    const cwd = renderRunTemplate(entry.cwd, { targetRepo, evidenceDir });
    const stdoutPath = path.join(evidenceDir, `validation-${index + 1}.stdout.txt`);
    const stderrPath = path.join(evidenceDir, `validation-${index + 1}.stderr.txt`);
    const result = spawnSync("sh", ["-lc", command], {
      cwd,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
    fs.writeFileSync(stdoutPath, result.stdout || "");
    fs.writeFileSync(stderrPath, result.stderr || "");
    return {
      command,
      cwd,
      required: entry.required !== false,
      status: result.status === 0 ? "PASS" : "FAIL",
      exit_code: result.status === null ? 1 : result.status,
      summary: summarizeCommandResult(result),
      stdout_path: stdoutPath,
      stderr_path: stderrPath,
    };
  });
}

function renderRunTemplate(value, { targetRepo, evidenceDir }) {
  return String(value)
    .replaceAll("<TARGET_REPO>", targetRepo || "")
    .replaceAll("${TARGET_REPO}", targetRepo || "")
    .replaceAll("<EVIDENCE_DIR>", evidenceDir)
    .replaceAll("${EVIDENCE_DIR}", evidenceDir);
}

function summarizeCommandResult(result) {
  const exitCode = result.status === null ? 1 : result.status;
  const combined = `${result.stdout || ""}\n${result.stderr || ""}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-8)
    .join(" | ");
  return `exit=${exitCode}${combined ? `; ${combined}` : ""}`;
}

function gitChangedFiles(targetRepo) {
  const result = spawnSync("git", ["-C", targetRepo, "status", "--short", "--untracked-files=all"], {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (result.status !== 0) {
    return [];
  }
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .map(parsePorcelainPath)
    .filter(Boolean)
    .sort();
}

function materializedAllowedNewFiles({ packet, targetRepo }) {
  return (packet.allowed_files || [])
    .filter((item) => item?.state === "new")
    .map((item) => normalizeRepoPath(item.path))
    .filter((filePath) => {
      const resolved = path.resolve(targetRepo, filePath);
      const relative = path.relative(targetRepo, resolved);
      if (relative.startsWith("..") || path.isAbsolute(relative)) {
        return false;
      }
      return fs.existsSync(resolved);
    });
}

function localRunnerOperationFiles(evidenceDir) {
  const file = path.join(evidenceDir, "local-runner-result.json");
  if (!fs.existsSync(file)) {
    return [];
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return (parsed.operations || [])
      .map((operation) => normalizeRepoPath(operation.path))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function uniqueSorted(items) {
  return [...new Set(items.filter(Boolean))].sort();
}

function parsePorcelainPath(line) {
  const rawPath = line.slice(3);
  if (!rawPath) {
    return null;
  }
  const renameMarker = " -> ";
  const pathPart = rawPath.includes(renameMarker) ? rawPath.split(renameMarker).at(-1) : rawPath;
  return normalizeRepoPath(pathPart.replace(/^"|"$/g, ""));
}

function normalizeRepoPath(filePath) {
  return String(filePath || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

function writeGateCompletion({ evidenceDir, plan, status, validationResults, changedFiles, invalidChangedFiles, forbiddenTouched, modelResult, browserProofResult }) {
  const file = path.join(evidenceDir, "gate-completion.json");
  const missingEvidence = [];
  if (modelResult.exit_code !== 0) {
    missingEvidence.push(`model exited with code ${modelResult.exit_code}`);
  }
  for (const item of validationResults) {
    if (item.required && item.status !== "PASS") {
      missingEvidence.push(`validation failed: ${item.command}`);
    }
  }
  if (invalidChangedFiles.length) {
    missingEvidence.push(`out-of-scope changed files: ${invalidChangedFiles.join(", ")}`);
  }
  if (forbiddenTouched.length) {
    missingEvidence.push(`forbidden files touched: ${forbiddenTouched.join(", ")}`);
  }

  const gates = [
    {
      id: "contained-harness",
      status,
      selected_in_plan: true,
      evidence: [
        ...validationResults.map((item) => ({
          kind: "command",
          path_or_command: `cd ${item.cwd} && ${item.command}`,
          summary: item.summary,
        })),
        {
          kind: "command",
          path_or_command: `git -C ${plan.target_repo || "<target-repo>"} status --short --untracked-files=all`,
          summary: changedFiles.length ? `changed files: ${changedFiles.join(", ")}` : "no changed files reported",
        },
      ],
      ...(missingEvidence.length ? { missing_evidence: missingEvidence } : {}),
    },
  ];

  if ((plan.lane.required_artifacts || []).includes("browser-validation")) {
    gates.push({
      id: "audio/browser capability gate",
      status: browserProofResult?.status || "BLOCKED",
      selected_in_plan: true,
      evidence: browserProofResult
        ? [
            {
              kind: "command",
              path_or_command: browserProofResult.command,
              summary: browserProofResult.summary,
            },
            {
              kind: "json",
              path_or_command: path.join(evidenceDir, "browser-validation.json"),
              summary: browserProofResult.status === "PASS"
                ? "Browser validation artifact generated by FF5 browser proof runner."
                : "Browser validation artifact missing or failed.",
            },
          ]
        : [],
      ...(browserProofResult?.status === "PASS" ? {} : { missing_evidence: ["browser-proof-runner did not pass"] }),
    });
  }

  writeJson(file, {
    schema_version: "1.0.0",
    artifact_type: "gate-completion",
    status,
    generated_at: new Date().toISOString(),
    scope: {
      session: `${plan.lane.id}/${plan.model.id}`,
      artifact_path: file,
      contained_harness: true,
      product_repo_mutated: false,
    },
    closeout_mode: status === "PASS" ? "local_harness_verified_not_promoted" : "blocked",
    gates,
    ...((plan.lane.required_artifacts || []).includes("browser-validation")
      ? { browser_validation: path.join(evidenceDir, "browser-validation.json") }
      : {}),
    notes: status === "PASS"
      ? "FF5 harness verified the isolated lane worktree and did not promote it."
      : "FF5 harness blocked lane promotion because required proof was missing or scope control failed.",
  });
  return file;
}

function runArtifactValidation(evidenceDir, requiredArtifacts) {
  const args = [
    "workflow/scripts/validate-evidence-artifacts.mjs",
    evidenceDir,
    "--require",
    requiredArtifacts.join(","),
    "--json",
  ];
  const result = spawnSync(process.execPath, args, {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  return {
    command: `node workflow/scripts/validate-evidence-artifacts.mjs ${shellQuote(evidenceDir)} --require ${requiredArtifacts.join(",")}`,
    status: result.status === 0 ? "PASS" : "FAIL",
    exit_code: result.status === null ? 1 : result.status,
    summary: (result.stdout || result.stderr || "").trim(),
  };
}

function writeModelScorecard({ evidenceDir, plan, packet, validationResults, artifactValidation, changedFiles, invalidChangedFiles, forbiddenTouched, modelResult, taskSuccess, runStatus, score }) {
  const file = path.join(evidenceDir, "model-scorecard.json");
  const validationCommandRows = validationResults.map((item) => ({
    command: `cd ${item.cwd} && ${item.command}`,
    status: item.status,
    summary: item.summary,
    stdout_path: item.stdout_path,
    stderr_path: item.stderr_path,
  }));
  const teachArtifact = detectTeachArtifact({ plan, packet, targetRepo: plan.target_repo, changedFiles });

  writeJson(file, {
    schema_version: "1.0.0",
    artifact_type: "model-lane-scorecard",
    generated_at: new Date().toISOString(),
    lane_id: plan.lane.id,
    model_id: plan.model.id,
    task_packet: plan.task_packet || "",
    evidence_dir: evidenceDir,
    status: taskSuccess ? "PASS" : runStatus,
    score,
    metrics: {
      task_success: taskSuccess,
      invented_paths: 0,
      ignored_instructions: invalidChangedFiles.length || forbiddenTouched.length ? 1 : 0,
      invalid_edits: invalidChangedFiles.length + forbiddenTouched.length,
      test_status: validationResults.every((item) => item.status === "PASS") ? "PASS" : "FAIL",
      evidence_status: artifactValidation.status,
      repair_loops: modelResult.repair_loops || 0,
      token_input: modelResult.token_input,
      token_output: modelResult.token_output,
      elapsed_ms: modelResult.elapsed_ms,
      teach_artifact_status: teachArtifact.status,
    },
    evidence: {
      task_packet: plan.task_packet || "",
      validation_commands: validationCommandRows,
      artifact_validation: {
        command: artifactValidation.command,
        status: artifactValidation.status,
        summary: artifactValidation.summary,
      },
      changed_files: changedFiles,
      ...(teachArtifact.path ? { teach_artifact: teachArtifact.path } : {}),
    },
    verdict: {
      classification: taskSuccess ? "qualified" : runStatus === "BLOCKED" ? "blocked" : "not_qualified",
      permission_effect: taskSuccess && score >= plan.lane.promotion_threshold ? "keep_current" : "supervisor_required",
      reason: taskSuccess
        ? `Lane met threshold ${plan.lane.promotion_threshold} with harness-owned validation.`
        : `Lane failed: ${scorecardFailureReason({ validationResults, artifactValidation, invalidChangedFiles, forbiddenTouched, modelResult })}`,
    },
  });
  return file;
}

function detectTeachArtifact({ plan, packet, targetRepo, changedFiles }) {
  const allowedTeachPaths = (packet.allowed_files || [])
    .map((item) => normalizeRepoPath(item.path))
    .filter(isTeachArtifactPath);
  const changedTeachPaths = (changedFiles || [])
    .map(normalizeRepoPath)
    .filter(isTeachArtifactPath);
  const expected = plan.lane.id === "teach-artifact-generation" || allowedTeachPaths.length > 0;
  if (!expected) {
    return { status: "NOT_APPLICABLE", path: null };
  }

  const candidates = uniqueSorted([...changedTeachPaths, ...allowedTeachPaths]);
  for (const candidate of candidates) {
    const absolute = targetRepo ? path.resolve(targetRepo, candidate) : null;
    if (absolute && fs.existsSync(absolute) && fs.statSync(absolute).isFile() && fs.statSync(absolute).size > 0) {
      return { status: "PASS", path: candidate };
    }
  }

  return {
    status: "MISSING",
    path: candidates[0] || null,
  };
}

function isTeachArtifactPath(filePath) {
  const normalized = normalizeRepoPath(filePath).toLowerCase();
  return normalized.startsWith("docs/teach/") || normalized.includes("/teach/") || normalized.includes("teach-artifact");
}

function laneScore({ modelExitPass, failedRequiredValidations, invalidChangedFiles, forbiddenTouched, evidencePass }) {
  let score = 100;
  if (!modelExitPass) score -= 30;
  score -= failedRequiredValidations.length * 30;
  score -= invalidChangedFiles.length * 20;
  score -= forbiddenTouched.length * 30;
  if (!evidencePass) score -= 20;
  return Math.max(0, Math.min(100, score));
}

function scorecardFailureReason({ validationResults, artifactValidation, invalidChangedFiles, forbiddenTouched, modelResult }) {
  const reasons = [];
  if (modelResult.exit_code !== 0) reasons.push(`model_exit=${modelResult.exit_code}`);
  const failed = validationResults.filter((item) => item.status !== "PASS");
  if (failed.length) reasons.push(`failed_validation=${failed.map((item) => item.command).join("; ")}`);
  if (artifactValidation.status !== "PASS") reasons.push("artifact_validation_failed");
  if (invalidChangedFiles.length) reasons.push(`invalid_edits=${invalidChangedFiles.join(", ")}`);
  if (forbiddenTouched.length) reasons.push(`forbidden_touched=${forbiddenTouched.join(", ")}`);
  return reasons.join(" | ") || "unknown";
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function claudeRunMetrics(result) {
  const metrics = {
    exit_code: result.status === null ? 1 : result.status,
    token_input: null,
    token_output: null,
    elapsed_ms: null,
    repair_loops: 0,
  };
  try {
    const parsed = JSON.parse(result.stdout || "{}");
    metrics.elapsed_ms = Number.isInteger(parsed.duration_ms) ? parsed.duration_ms : null;
    metrics.repair_loops = Number.isInteger(parsed.repair_loops) ? parsed.repair_loops : 0;
    const usage = parsed.usage || {};
    metrics.token_input = Number.isInteger(usage.input_tokens) ? usage.input_tokens : null;
    metrics.token_output = Number.isInteger(usage.output_tokens) ? usage.output_tokens : null;
  } catch {
    // Keep null metrics when the launcher did not return JSON.
  }
  return metrics;
}

async function doctor(configs, opts) {
  const checks = [
    ...validateConfigs(configs),
    frameworkCheck(configs),
    gitHooksCheck(),
    ...(await serviceChecks(configs, opts.live)),
  ];

  const hasFail = checks.some((check) => check.status === "FAIL");
  const hasWarn = checks.some((check) => check.status === "WARN");
  return {
    command: "doctor",
    status: hasFail ? "FAIL" : hasWarn ? "WARN" : "PASS",
    live: opts.live,
    checks,
  };
}

async function run(opts) {
  const configs = loadConfigs();

  if (opts.command === "doctor" || opts.command === "status") {
    return doctor(configs, opts);
  }

  if (opts.command === "lanes") {
    const checks = validateConfigs(configs).filter((check) => (
      check.id === "golden_lanes_configured" || check.id === "golden_task_packets_configured"
    ));
    return {
      command: "lanes",
      status: checks.some((check) => check.status === "FAIL") ? "FAIL" : "PASS",
      lanes: laneRows(configs),
      checks,
    };
  }

  if (opts.command === "routes") {
    const checks = validateConfigs(configs).filter((check) => check.id.includes("routes"));
    return {
      command: "routes",
      status: checks.some((check) => check.status === "FAIL") ? "FAIL" : "PASS",
      routes: routeRows(configs),
      checks,
    };
  }

  if (opts.command === "services") {
    const checks = await serviceChecks(configs, opts.live);
    return {
      command: "services",
      status: checks.some((check) => check.status === "FAIL") ? "FAIL" : checks.some((check) => check.status === "WARN") ? "WARN" : "PASS",
      live: opts.live,
      checks,
    };
  }

  if (opts.command === "benchmark-models" || opts.command === "benchmark") {
    const plan = benchmarkModelsPlan(configs, opts);
    const launchEnabled = process.env[configs.runtime.launch_guard_env] === "1";
    const dryRun = opts.dryRun || !launchEnabled;
    const report = {
      command: "benchmark-models",
      status: plan.status === "FAIL" ? "FAIL" : dryRun ? "DRY_RUN" : "EXEC",
      dry_run: dryRun,
      launch_enabled: launchEnabled,
      plan,
    };
    if (plan.status === "FAIL") {
      process.exitCode = 1;
      return report;
    }
    if (dryRun) {
      report.note = `Set ${configs.runtime.launch_guard_env}=1 after reviewing the matrix to execute each run-lane entry.`;
      return report;
    }

    const preflightErrors = benchmarkExecutionPreflight(plan);
    if (preflightErrors.length) {
      process.exitCode = 1;
      return {
        ...report,
        status: "FAIL",
        errors: preflightErrors,
      };
    }

    const doctorReport = await doctor(configs, { ...opts, live: false });
    if (doctorReport.status === "FAIL") {
      process.exitCode = 1;
      return {
        ...report,
        status: "FAIL",
        error: "Doctor failed; refusing to execute benchmark matrix.",
        doctor: doctorReport,
      };
    }

    const execution = runBenchmarkMatrix({ plan, opts });
    report.execution = execution;
    report.status = execution.status;
    process.exitCode = execution.status === "PASS" ? 0 : 1;
    return report;
  }

  if (opts.command === "run-lane") {
    const plan = runLanePlan(configs, opts);
    const launchEnabled = process.env[configs.runtime.launch_guard_env] === "1";
    const dryRun = opts.dryRun || !launchEnabled;
    const report = {
      command: "run-lane",
      status: plan.status === "FAIL" ? "FAIL" : dryRun ? "DRY_RUN" : "EXEC",
      dry_run: dryRun,
      launch_enabled: launchEnabled,
      plan,
    };

    if (plan.status === "FAIL") {
      process.exitCode = 1;
      return report;
    }

    if (dryRun) {
      report.note = `Set ${configs.runtime.launch_guard_env}=1 and supply a valid --task-packet to execute the lane.`;
      return report;
    }

    if (plan.task_packet_validation.status !== "PASS") {
      return {
        command: "run-lane",
        status: "FAIL",
        error: "Task packet is required and must pass validation before live lane execution.",
        plan,
      };
    }

    const doctorReport = await doctor(configs, { ...opts, live: false });
    if (doctorReport.status === "FAIL") {
      return {
        command: "run-lane",
        status: "FAIL",
        error: "Doctor failed; refusing to run lane.",
        doctor: doctorReport,
        plan,
      };
    }

    fs.mkdirSync(path.resolve(plan.evidence_dir), { recursive: true });

    const spawnOptions = {
      cwd: rootDir,
      env: process.env,
    };
    const captureOutput = Boolean(plan.stdin) || plan.launcher === "ollama-fileops";
    if (captureOutput) {
      if (plan.stdin) {
        spawnOptions.input = plan.stdin;
      }
      spawnOptions.encoding = "utf8";
      spawnOptions.maxBuffer = 50 * 1024 * 1024;
    } else {
      spawnOptions.stdio = "inherit";
    }

    const result = spawnSync(plan.command, plan.args, spawnOptions);
    if (captureOutput) {
      fs.writeFileSync(path.join(path.resolve(plan.evidence_dir), "model-stdout.json"), result.stdout || "");
      fs.writeFileSync(path.join(path.resolve(plan.evidence_dir), "model-stderr.txt"), result.stderr || "");
      if (!opts.json) {
        if (result.stdout) process.stdout.write(result.stdout);
        if (result.stderr) process.stderr.write(result.stderr);
      }
    }

    const modelResult = claudeRunMetrics(result);
    const postRun = finalizeLaneRun({ plan, modelResult });
    report.post_run = postRun;
    report.status = postRun.status;
    process.exitCode = postRun.status === "PASS" ? 0 : 1;
    return report;
  }

  if (opts.command === "launch" || opts.command === "start") {
    const plan = plannedLaunch(configs, opts.target);
    if (plan.status !== "PASS") {
      return {
        command: "launch",
        status: "FAIL",
        error: plan.error,
      };
    }

    const launchEnabled = process.env[configs.runtime.launch_guard_env] === "1";
    const dryRun = opts.dryRun || !launchEnabled;
    const report = {
      command: "launch",
      status: dryRun ? "DRY_RUN" : "EXEC",
      dry_run: dryRun,
      launch_enabled: launchEnabled,
      plan,
    };

    if (dryRun) {
      report.note = `Set ${configs.runtime.launch_guard_env}=1 to exec after doctor passes.`;
      return report;
    }

    const doctorReport = await doctor(configs, { ...opts, live: false });
    if (doctorReport.status === "FAIL") {
      return {
        command: "launch",
        status: "FAIL",
        error: "Doctor failed; refusing to launch.",
        doctor: doctorReport,
      };
    }

    const result = spawnSync(plan.command, plan.args, {
      cwd: rootDir,
      stdio: "inherit",
      env: process.env,
    });
    process.exitCode = result.status === null ? 1 : result.status;
    return report;
  }

  throw new Error(`Unknown command: ${opts.command}`);
}

function printReport(report, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }

  process.stdout.write(`${report.status} ${report.command}\n`);

  if (report.error) {
    process.stdout.write(`error: ${report.error}\n`);
  }

  if (report.routes) {
    for (const route of report.routes) {
      process.stdout.write(`- ${route.task_class}: ${route.model} (${route.profile}) ${route.status}\n`);
    }
  }

  if (report.lanes) {
    for (const lane of report.lanes) {
      process.stdout.write(`- ${lane.id}: ${lane.task_class} artifacts=${lane.required_artifacts.join(",")} threshold=${lane.promotion_threshold}\n`);
    }
  }

  if (report.checks) {
    for (const check of report.checks) {
      const detail = summarizeCheck(check);
      process.stdout.write(`- ${check.status} ${check.id}${detail ? `: ${detail}` : ""}\n`);
    }
  }

  if (report.plan) {
    if (report.command === "benchmark-models") {
      process.stdout.write(`lanes: ${report.plan.lane_count || 0}\n`);
      process.stdout.write(`models: ${report.plan.model_count || 0}\n`);
      process.stdout.write(`runs: ${report.plan.run_count || 0}\n`);
      process.stdout.write(`evidence_root: ${report.plan.evidence_root || "<missing>"}\n`);
      process.stdout.write(`task_packet_dir: ${report.plan.task_packet_dir || "<none>"}\n`);
      process.stdout.write(`scorecard_schema: ${report.plan.scorecard_schema || "<missing>"}\n`);
      for (const error of report.plan.errors || []) {
        process.stdout.write(`error: ${error}\n`);
      }
      for (const run of report.plan.runs || []) {
        const packetStatus = run.task_packet_validation?.status || "n/a";
        process.stdout.write(`- ${run.lane_id}/${run.model_id}: ${run.status} packet=${packetStatus} scorecard=${run.scorecard_path}\n`);
        if (run.run_command) {
          process.stdout.write(`  command: ${run.run_command}\n`);
        }
        if (run.result_validation) {
          process.stdout.write(`  result_validation: ${run.result_validation}\n`);
        }
      }
    } else if (report.command === "run-lane" && report.plan.lane) {
      process.stdout.write(`lane: ${report.plan.lane.id}\n`);
      process.stdout.write(`task_class: ${report.plan.lane.task_class}\n`);
      process.stdout.write(`model: ${report.plan.model.id} (${report.plan.model.launcher_profile}) ${report.plan.model.permission}\n`);
      process.stdout.write(`evidence_dir: ${report.plan.evidence_dir}\n`);
      process.stdout.write(`task_packet: ${report.plan.task_packet || "<pending>"}\n`);
      process.stdout.write(`task_packet_validation: ${report.plan.task_packet_validation.status}\n`);
      for (const error of report.plan.task_packet_validation.errors || []) {
        process.stdout.write(`  - ${error}\n`);
      }
      for (const warning of report.plan.warnings || []) {
        process.stdout.write(`warning: ${warning}\n`);
      }
      process.stdout.write(`post_run_validation: ${report.plan.post_run_validation}\n`);
      process.stdout.write(`result_validation: ${report.plan.result_validation}\n`);
      process.stdout.write(`launch_mode: ${report.plan.launch_mode}\n`);
      process.stdout.write(`launcher: ${report.plan.command} ${report.plan.args.map(shellQuote).join(" ")}\n`);
    } else {
      process.stdout.write(`target: ${report.plan.target}\n`);
      process.stdout.write(`task_class: ${report.plan.task_class}\n`);
      process.stdout.write(`model: ${report.plan.model}\n`);
      process.stdout.write(`launcher: ${report.plan.command} ${report.plan.args.join(" ")}\n`);
    }
  }

  if (report.post_run) {
    process.stdout.write(`post_run: ${report.post_run.status}\n`);
    process.stdout.write(`scorecard: ${report.post_run.scorecard}\n`);
    process.stdout.write(`gate_completion: ${report.post_run.gate_completion}\n`);
    process.stdout.write(`model_exit_code: ${report.post_run.model_exit_code}\n`);
    for (const item of report.post_run.validation_commands || []) {
      process.stdout.write(`validation: ${item.status} ${item.command}\n`);
    }
    if (report.post_run.invalid_changed_files?.length) {
      process.stdout.write(`invalid_changed_files: ${report.post_run.invalid_changed_files.join(", ")}\n`);
    }
    if (report.post_run.forbidden_touched?.length) {
      process.stdout.write(`forbidden_touched: ${report.post_run.forbidden_touched.join(", ")}\n`);
    }
  }

  if (report.execution) {
    process.stdout.write(`execution: ${report.execution.status}\n`);
    process.stdout.write(`runs: ${report.execution.passed}/${report.execution.run_count} passed\n`);
    for (const run of report.execution.runs || []) {
      process.stdout.write(`- ${run.status} ${run.lane_id}/${run.model_id}: ${run.summary}\n`);
      process.stdout.write(`  scorecard: ${run.scorecard_path}\n`);
    }
  }

  if (report.note) {
    process.stdout.write(`${report.note}\n`);
  }
}

function summarizeCheck(check) {
  if (check.error) return check.error;
  if (check.missing && check.missing.length) return `missing ${check.missing.join(", ")}`;
  if (check.errors && check.errors.length) return check.errors.join(", ");
  if (check.resolved) return check.resolved;
  if (check.url) return check.live_checked ? `${check.url} status=${check.http_status || "n/a"}` : check.url;
  if (Number.isInteger(check.count)) return `count=${check.count}`;
  if (Number.isInteger(check.route_count)) return `route_count=${check.route_count}`;
  if (Number.isInteger(check.lane_count)) return `lane_count=${check.lane_count}`;
  if (Number.isInteger(check.packet_count)) return `packet_count=${check.packet_count}`;
  if (check.note) return check.note;
  return "";
}

async function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.command === "--help" || opts.command === "help") {
      process.stdout.write(usage());
      return;
    }
    const report = await run(opts);
    printReport(report, opts.json);
    if (report.status === "FAIL") {
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage()}`);
    process.exitCode = 2;
  }
}

main();
