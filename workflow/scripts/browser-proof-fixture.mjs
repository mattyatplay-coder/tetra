#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);

const pngOnePixelRed = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR42mP8z8BQDwAFgwJ/l1V9lgAAAABJRU5ErkJggg==",
  "base64",
);

const defaultRoutes = {
  "ui-copy-control-tweak": "/settings/preferences",
  "component-style-screenshot": "/projects/demo/audio-studio",
  "protected-route-browser-proof": "/projects/demo",
};

function usage() {
  return `Usage:
  node workflow/scripts/browser-proof-fixture.mjs --lane <lane-id> --model <model-id> --evidence-dir <dir> [options]

Options:
  --target-repo <dir>     Product repo path named in app_under_test. Defaults to this repo.
  --task-packet <file>    Task packet path. Defaults to harness/task-packets/agentos/<lane>.task-packet.json.
  --base-url <url>        Base URL to record. Defaults to http://127.0.0.1:3000.
  --route <path>          Route to record. Defaults to the lane fixture route.
  --no-scorecard          Do not write model-scorecard.json.
  --json                  Emit a JSON report.
  --help                  Show this help.

This command creates deterministic fixture evidence for browser-proof harness testing.
It does not prove a real product route loaded.
`;
}

function parseArgs(argv) {
  const opts = {
    baseUrl: "http://127.0.0.1:3000",
    evidenceDir: null,
    json: false,
    lane: null,
    model: null,
    route: null,
    taskPacket: null,
    targetRepo: rootDir,
    writeScorecard: true,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--no-scorecard") {
      opts.writeScorecard = false;
    } else if (arg === "--lane") {
      opts.lane = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--lane=")) {
      opts.lane = arg.slice("--lane=".length);
    } else if (arg === "--model") {
      opts.model = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--model=")) {
      opts.model = arg.slice("--model=".length);
    } else if (arg === "--evidence-dir") {
      opts.evidenceDir = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--evidence-dir=")) {
      opts.evidenceDir = arg.slice("--evidence-dir=".length);
    } else if (arg === "--target-repo") {
      opts.targetRepo = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--target-repo=")) {
      opts.targetRepo = arg.slice("--target-repo=".length);
    } else if (arg === "--task-packet") {
      opts.taskPacket = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--task-packet=")) {
      opts.taskPacket = arg.slice("--task-packet=".length);
    } else if (arg === "--base-url") {
      opts.baseUrl = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--base-url=")) {
      opts.baseUrl = arg.slice("--base-url=".length);
    } else if (arg === "--route") {
      opts.route = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--route=")) {
      opts.route = arg.slice("--route=".length);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!opts.help) {
    if (!opts.lane) throw new Error("Missing --lane.");
    if (!opts.model) throw new Error("Missing --model.");
    if (!opts.evidenceDir) throw new Error("Missing --evidence-dir.");
  }

  if (opts.evidenceDir) opts.evidenceDir = path.resolve(opts.evidenceDir);
  if (opts.targetRepo) opts.targetRepo = path.resolve(opts.targetRepo);
  if (!opts.taskPacket && opts.lane) {
    opts.taskPacket = path.join(rootDir, "harness", "task-packets", "agentos", `${opts.lane}.task-packet.json`);
  } else if (opts.taskPacket) {
    opts.taskPacket = path.isAbsolute(opts.taskPacket)
      ? path.resolve(opts.taskPacket)
      : path.resolve(rootDir, opts.taskPacket);
  }
  opts.route = opts.route || defaultRoutes[opts.lane] || `/${opts.lane}`;
  return opts;
}

function requireNext(argv, index, arg) {
  if (!argv[index]) {
    throw new Error(`${arg} requires a value`);
  }
  return argv[index];
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function loadLane(laneId) {
  const registry = readJson(path.join(rootDir, "harness", "lanes", "golden-task-lanes.json"));
  return (registry.lanes || []).find((item) => item.id === laneId) || null;
}

function loadModel(modelId) {
  const registry = readJson(path.join(rootDir, "configs", "models", "models.json"));
  return (registry.models || []).find((item) => item.id === modelId) || null;
}

function createBrowserValidation({ opts, lane, timestamp, screenshotPath }) {
  return {
    schema_version: "1.0.0",
    artifact_type: "browser-validation",
    status: "PASS",
    generated_at: timestamp,
    app_under_test: {
      path: opts.targetRepo,
      base_url: opts.baseUrl,
      contained_harness: true,
    },
    commands: [
      {
        command: fixtureCommand(opts),
        status: "PASS",
        exit_code: 0,
        notes: "Deterministic browser-proof fixture; not a real product browser run.",
      },
    ],
    routes: [
      {
        path: opts.route,
        status: "PASS",
        loaded: true,
        notes: `Fixture route for lane ${lane.id}; real browser proof must replace this artifact before product promotion.`,
      },
    ],
    viewports: [
      {
        name: "desktop",
        width: 1440,
        height: 900,
        scroll_width: 1440,
        canvas_width: null,
        canvas_height: null,
        horizontal_overflow: false,
        controls_usable: true,
        notes: "Fixture viewport record.",
      },
      {
        name: "mobile",
        width: 390,
        height: 844,
        scroll_width: 390,
        canvas_width: null,
        canvas_height: null,
        horizontal_overflow: false,
        controls_usable: true,
        notes: "Fixture narrow viewport record.",
      },
    ],
    actions: [
      {
        name: "fixture-visible-result-assertion",
        route: opts.route,
        method: "assertion",
        status: "PASS",
        expected: "Browser evidence schema can represent a nonblank screenshot, loaded route, usable controls, and clean console.",
        actual: "Fixture artifact contains loaded route, usable controls, nonblank screenshot metadata, and zero app-origin console errors.",
        tool_artifact: screenshotPath,
        notes: "Harness-positive fixture only.",
      },
    ],
    screenshots: [
      {
        path: screenshotPath,
        route: opts.route,
        viewport: "desktop",
        status: "PASS",
        pixel_sample: {
          unique_colors: 1,
          nonblank: true,
          crop: "1x1 deterministic fixture pixel",
        },
        notes: "Generated deterministic PNG fixture.",
      },
    ],
    console: {
      app_origin_errors: 0,
      tool_artifact_errors: 0,
      entries: [],
    },
    warnings: [],
    notes: "Fixture proves browser-validation artifact validation, not live application rendering.",
  };
}

function createWarningLedger({ opts, timestamp }) {
  const file = path.join(opts.evidenceDir, "warning-ledger.json");
  return {
    schema_version: "1.0.0",
    artifact_type: "warning-ledger",
    status: "PASS",
    generated_at: timestamp,
    scope: {
      session: `${opts.lane}/${opts.model}/browser-proof-fixture`,
      artifact_path: file,
      contained_harness: true,
    },
    warnings: [],
    summary: {
      blocker: 0,
      accepted_caveat: 0,
      deferred_issue: 0,
    },
    notes: "Fixture warning ledger intentionally records an empty observed-warning set.",
  };
}

function createGateCompletion({ opts, lane, timestamp, artifactValidationCommand }) {
  const file = path.join(opts.evidenceDir, "gate-completion.json");
  const gates = [
    {
      id: "contained-harness",
      status: "PASS",
      selected_in_plan: true,
      evidence: [
        {
          kind: "command",
          path_or_command: fixtureCommand(opts),
          summary: "Generated deterministic browser-proof fixture artifacts inside the evidence directory.",
        },
        {
          kind: "command",
          path_or_command: artifactValidationCommand,
          summary: `Validated required artifacts: ${lane.required_artifacts.join(", ")}.`,
        },
      ],
    },
    {
      id: "audio/browser capability gate",
      status: "PASS",
      selected_in_plan: true,
      evidence: [
        {
          kind: "json",
          path_or_command: path.join(opts.evidenceDir, "browser-validation.json"),
          summary: "Browser-validation fixture names route, viewports, screenshot, actions, and console state.",
        },
        {
          kind: "screenshot",
          path_or_command: path.join(opts.evidenceDir, "screenshots", `${safePathSegment(lane.id)}-desktop.png`),
          summary: "Deterministic nonblank PNG fixture exists for schema-level screenshot validation.",
        },
      ],
    },
  ];

  if ((lane.required_artifacts || []).includes("warning-ledger")) {
    gates.push({
      id: "warning classification",
      status: "PASS",
      selected_in_plan: true,
      evidence: [
        {
          kind: "json",
          path_or_command: path.join(opts.evidenceDir, "warning-ledger.json"),
          summary: "Warning ledger fixture classifies the observed-warning set as empty.",
        },
      ],
    });
  }

  return {
    schema_version: "1.0.0",
    artifact_type: "gate-completion",
    status: "PASS",
    generated_at: timestamp,
    scope: {
      session: `${opts.lane}/${opts.model}/browser-proof-fixture`,
      artifact_path: file,
      contained_harness: true,
      product_repo_mutated: false,
    },
    closeout_mode: "local_harness_verified_not_promoted",
    gates,
    browser_validation: path.join(opts.evidenceDir, "browser-validation.json"),
    ...((lane.required_artifacts || []).includes("warning-ledger")
      ? { warnings_ledger: path.join(opts.evidenceDir, "warning-ledger.json") }
      : {}),
    notes: "Fixture closeout is for harness validation only and must not be promoted as product browser proof.",
  };
}

function createScorecard({ opts, lane, timestamp, artifactValidation }) {
  const pass = artifactValidation.status === "PASS";
  return {
    schema_version: "1.0.0",
    artifact_type: "model-lane-scorecard",
    generated_at: timestamp,
    lane_id: lane.id,
    model_id: opts.model,
    task_packet: opts.taskPacket,
    evidence_dir: opts.evidenceDir,
    status: pass ? "PASS" : "FAIL",
    qualification_scope: "harness_fixture",
    score: pass ? 100 : 0,
    metrics: {
      task_success: pass,
      invented_paths: 0,
      ignored_instructions: 0,
      invalid_edits: 0,
      test_status: pass ? "PASS" : "FAIL",
      evidence_status: artifactValidation.status,
      repair_loops: 0,
      token_input: 0,
      token_output: 0,
      elapsed_ms: 0,
      teach_artifact_status: "NOT_APPLICABLE",
    },
    evidence: {
      task_packet: opts.taskPacket,
      validation_commands: [
        {
          command: fixtureCommand(opts),
          status: "PASS",
          summary: "Harness fixture generated deterministic browser evidence; no product code was changed.",
        },
      ],
      artifact_validation: {
        command: artifactValidation.command,
        status: artifactValidation.status,
        summary: artifactValidation.summary,
      },
      changed_files: [],
    },
    verdict: {
      classification: pass ? "qualified" : "not_qualified",
      permission_effect: "supervisor_required",
      reason: pass
        ? "Fixture validates browser-proof evidence plumbing only; it does not grant product-task permission."
        : "Fixture browser-proof evidence failed validation.",
    },
  };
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

function fixtureCommand(opts) {
  return [
    "node workflow/scripts/browser-proof-fixture.mjs",
    "--lane",
    shellQuote(opts.lane),
    "--model",
    shellQuote(opts.model),
    "--evidence-dir",
    shellQuote(opts.evidenceDir),
  ].join(" ");
}

function safePathSegment(value) {
  return String(value).replace(/[^A-Za-z0-9._-]/g, "_");
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(usage());
      return;
    }

    const lane = loadLane(opts.lane);
    if (!lane) throw new Error(`Unknown lane: ${opts.lane}`);
    const model = loadModel(opts.model);
    if (!model) throw new Error(`Unknown model: ${opts.model}`);
    if (!(lane.required_artifacts || []).includes("browser-validation")) {
      throw new Error(`Lane ${lane.id} does not require browser-validation; fixture is only for browser-proof lanes.`);
    }
    if (!fs.existsSync(opts.taskPacket)) {
      throw new Error(`Task packet does not exist: ${opts.taskPacket}`);
    }

    fs.mkdirSync(opts.evidenceDir, { recursive: true });
    const screenshotDir = path.join(opts.evidenceDir, "screenshots");
    fs.mkdirSync(screenshotDir, { recursive: true });
    const screenshotPath = path.join(screenshotDir, `${safePathSegment(lane.id)}-desktop.png`);
    fs.writeFileSync(screenshotPath, pngOnePixelRed);

    const timestamp = new Date().toISOString();
    writeJson(
      path.join(opts.evidenceDir, "browser-validation.json"),
      createBrowserValidation({ opts, lane, timestamp, screenshotPath }),
    );
    if ((lane.required_artifacts || []).includes("warning-ledger")) {
      writeJson(path.join(opts.evidenceDir, "warning-ledger.json"), createWarningLedger({ opts, timestamp }));
    }

    const artifactValidationCommand = `node workflow/scripts/validate-evidence-artifacts.mjs ${shellQuote(opts.evidenceDir)} --require ${lane.required_artifacts.join(",")}`;
    writeJson(
      path.join(opts.evidenceDir, "gate-completion.json"),
      createGateCompletion({ opts, lane, timestamp, artifactValidationCommand }),
    );

    const artifactValidation = runArtifactValidation(opts.evidenceDir, lane.required_artifacts || []);
    if (opts.writeScorecard) {
      writeJson(
        path.join(opts.evidenceDir, "model-scorecard.json"),
        createScorecard({ opts, lane, timestamp, artifactValidation }),
      );
    }

    const report = {
      command: "browser-proof-fixture",
      status: artifactValidation.status,
      lane: lane.id,
      model: model.id,
      evidence_dir: opts.evidenceDir,
      required_artifacts: lane.required_artifacts || [],
      artifacts: {
        browser_validation: path.join(opts.evidenceDir, "browser-validation.json"),
        warning_ledger: (lane.required_artifacts || []).includes("warning-ledger")
          ? path.join(opts.evidenceDir, "warning-ledger.json")
          : null,
        gate_completion: path.join(opts.evidenceDir, "gate-completion.json"),
        model_scorecard: opts.writeScorecard ? path.join(opts.evidenceDir, "model-scorecard.json") : null,
        screenshot: screenshotPath,
      },
      artifact_validation: artifactValidation,
      notes: "Fixture evidence validates harness plumbing only; replace with real Playwright/browser artifacts for product promotion.",
    };

    if (opts.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(`${report.status} browser-proof-fixture\n`);
      process.stdout.write(`lane: ${report.lane}\n`);
      process.stdout.write(`model: ${report.model}\n`);
      process.stdout.write(`evidence_dir: ${report.evidence_dir}\n`);
      process.stdout.write(`artifact_validation: ${report.artifact_validation.status}\n`);
    }
    if (report.status !== "PASS") {
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage()}`);
    process.exitCode = 2;
  }
}

main();
