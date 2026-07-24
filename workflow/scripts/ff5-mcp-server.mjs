#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);

const protocolVersion = "2025-06-18";
const serverInfo = {
  name: "ff5-mcp",
  version: "0.1.0",
};

const toolDefinitions = [
  {
    name: "ff5_doctor",
    description: "Run FF5 doctor checks. Use live=true only when service availability should be probed.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        live: {
          type: "boolean",
          default: false,
          description: "Probe live services such as Claude Code, Ollama, and LiteLLM.",
        },
      },
    },
  },
  {
    name: "ff5_list_lanes",
    description: "List the registered FF5 golden task lanes.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "ff5_routes",
    description: "Show the FF5 route registry and current model/task routing.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "ff5_dry_run_lane",
    description: "Resolve a lane/model/task packet plan without executing edits.",
    inputSchema: laneInputSchema({ live: false }),
  },
  {
    name: "ff5_run_lane_live",
    description: "Execute an FF5 lane through the harness. Requires FF5_MCP_ALLOW_LIVE=1 and confirm_live_execution='FF5_ENABLE_LAUNCH=1'.",
    inputSchema: laneInputSchema({ live: true }),
  },
  {
    name: "ff5_validate_lane_result",
    description: "Validate a completed lane evidence directory and model scorecard.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["evidence_dir", "lane", "model"],
      properties: {
        evidence_dir: {
          type: "string",
          description: "Evidence directory produced by the lane run.",
        },
        lane: {
          type: "string",
          description: "Golden task lane id.",
        },
        model: {
          type: "string",
          description: "FF5 model id.",
        },
      },
    },
  },
  {
    name: "ff5_validate_product_loop",
    description: "Validate full FF5 product-loop proof: lane evidence, plan, review, browser proof, Teach artifact, skill candidate, and clean target repo.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["evidence_dir", "target_repo"],
      properties: {
        evidence_dir: {
          type: "string",
          description: "Evidence directory produced by the completed product loop.",
        },
        target_repo: {
          type: "string",
          description: "Absolute target product repo path that should be clean and committed.",
        },
      },
    },
  },
  {
    name: "ff5_qualify_models",
    description: "Aggregate validated model scorecards from an evidence root or a list of evidence directories.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        evidence_root: {
          type: "string",
          description: "Root folder containing lane/model evidence cells.",
        },
        evidence_dirs: {
          type: "array",
          items: { type: "string" },
          description: "Specific evidence directories to aggregate.",
        },
        min_runs: {
          type: "integer",
          minimum: 1,
          maximum: 20,
          default: 3,
        },
      },
    },
  },
  {
    name: "ff5_guardrail_canaries",
    description: "Run deterministic FF5 adversarial guardrail canaries.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
];

function laneInputSchema({ live }) {
  const properties = {
    lane: {
      type: "string",
      description: "Golden task lane id.",
    },
    model: {
      type: "string",
      description: "FF5 model id, for example claude-sonnet.",
    },
    evidence_dir: {
      type: "string",
      description: "Absolute evidence directory, normally under /tmp.",
    },
    target_repo: {
      type: "string",
      description: "Absolute target product repo path.",
    },
    task_packet: {
      type: "string",
      description: "Task packet path under the FF5 repo.",
    },
    non_interactive: {
      type: "boolean",
      default: true,
      description: "Use Claude Code non-interactive print mode for cloud/Claude routes.",
    },
    max_budget_usd: {
      type: "number",
      minimum: 0,
      maximum: 20,
      description: "Optional Claude Code budget cap. Live calls are capped by FF5_MCP_MAX_BUDGET_USD.",
    },
    browser_proof_base_url: {
      type: "string",
      description: "Optional local browser proof base URL. Defaults allow only localhost/127.0.0.1/::1 unless FF5_MCP_ALLOWED_BROWSER_HOSTS is set.",
    },
    browser_proof_route: {
      type: "string",
      description: "Optional route path to validate, for example /settings/preferences.",
    },
    browser_proof_expect_text: {
      oneOf: [
        { type: "string" },
        { type: "array", items: { type: "string" } },
      ],
      description: "Text that must appear in browser proof. String or array.",
    },
    browser_proof_click_text: {
      oneOf: [
        { type: "string" },
        { type: "array", items: { type: "string" } },
      ],
      description: "Text labels to click before assertions. String or array.",
    },
    browser_proof_viewport: {
      oneOf: [
        { type: "string" },
        { type: "array", items: { type: "string" } },
      ],
      description: "Optional viewport entries accepted by browser-proof-runner, for example desktop=1440x900.",
    },
    browser_proof_playwright_dir: {
      type: "string",
      description: "Optional absolute directory whose node_modules provides Playwright.",
    },
    browser_proof_auth_state: {
      type: "string",
      description: "Optional absolute Playwright auth-state file.",
    },
  };
  if (live) {
    properties.confirm_live_execution = {
      type: "string",
      description: "Must equal FF5_ENABLE_LAUNCH=1 for live execution.",
    };
  }
  return {
    type: "object",
    additionalProperties: false,
    required: live
      ? ["lane", "model", "evidence_dir", "task_packet", "confirm_live_execution"]
      : ["lane", "model", "evidence_dir", "task_packet"],
    properties,
  };
}

function writeMessage(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function writeResult(id, result) {
  writeMessage({ jsonrpc: "2.0", id, result });
}

function writeError(id, code, message, data = undefined) {
  const error = { code, message };
  if (data !== undefined) {
    error.data = data;
  }
  writeMessage({ jsonrpc: "2.0", id: id ?? null, error });
}

function log(message) {
  process.stderr.write(`[ff5-mcp] ${message}\n`);
}

function handleRequest(request) {
  if (!request || request.jsonrpc !== "2.0" || typeof request.method !== "string") {
    writeError(request?.id, -32600, "Invalid JSON-RPC request");
    return;
  }

  try {
    if (request.method === "initialize") {
      writeResult(request.id, {
        protocolVersion,
        capabilities: {
          tools: {},
        },
        serverInfo,
      });
      return;
    }

    if (request.method === "notifications/initialized") {
      return;
    }

    if (request.method === "ping") {
      writeResult(request.id, {});
      return;
    }

    if (request.method === "tools/list") {
      writeResult(request.id, { tools: toolDefinitions });
      return;
    }

    if (request.method === "tools/call") {
      const params = request.params || {};
      const result = callTool(params.name, params.arguments || {});
      writeResult(request.id, {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
        isError: result.status === "ERROR",
      });
      return;
    }

    writeError(request.id, -32601, `Method not found: ${request.method}`);
  } catch (error) {
    writeError(request.id, -32000, error.message, { stack: error.stack });
  }
}

function callTool(name, args) {
  switch (name) {
    case "ff5_doctor":
      return runFf5(["doctor", ...(args.live ? ["--live"] : []), "--json"]);
    case "ff5_list_lanes":
      return runFf5(["lanes", "--json"]);
    case "ff5_routes":
      return runFf5(["routes", "--json"]);
    case "ff5_dry_run_lane":
      return runFf5(laneArgs(args, { live: false }));
    case "ff5_run_lane_live":
      return runLiveLane(args);
    case "ff5_validate_lane_result":
      return runFf5(validateLaneArgs(args));
    case "ff5_validate_product_loop":
      return runFf5(validateProductLoopArgs(args));
    case "ff5_qualify_models":
      return runFf5(qualifyArgs(args));
    case "ff5_guardrail_canaries":
      return runFf5(["guardrail-canaries", "--json"]);
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function laneArgs(args, { live }) {
  const lane = requiredString(args, "lane");
  const model = requiredString(args, "model");
  const evidenceDir = checkedEvidenceDir(requiredString(args, "evidence_dir"));
  const taskPacket = checkedTaskPacket(requiredString(args, "task_packet"));
  const commandArgs = [
    "run-lane",
    lane,
    "--model",
    model,
    "--evidence-dir",
    evidenceDir,
    "--task-packet",
    taskPacket,
  ];

  if (args.target_repo) {
    commandArgs.push("--target-repo", checkedTargetRepo(args.target_repo));
  }
  if (args.non_interactive !== false) {
    commandArgs.push("--non-interactive");
  }
  if (args.max_budget_usd !== undefined && args.max_budget_usd !== null) {
    commandArgs.push("--max-budget-usd", checkedBudget(args.max_budget_usd));
  }
  if (args.browser_proof_base_url) {
    commandArgs.push("--browser-proof-base-url", checkedBrowserBaseUrl(args.browser_proof_base_url));
  }
  if (args.browser_proof_route) {
    commandArgs.push("--browser-proof-route", checkedBrowserRoute(args.browser_proof_route));
  }
  for (const text of optionalStringList(args.browser_proof_expect_text, "browser_proof_expect_text")) {
    commandArgs.push("--browser-proof-expect-text", text);
  }
  for (const text of optionalStringList(args.browser_proof_click_text, "browser_proof_click_text")) {
    commandArgs.push("--browser-proof-click-text", text);
  }
  for (const viewport of optionalStringList(args.browser_proof_viewport, "browser_proof_viewport")) {
    commandArgs.push("--browser-proof-viewport", viewport);
  }
  if (args.browser_proof_playwright_dir) {
    commandArgs.push("--browser-proof-playwright-dir", checkedBrowserProofDir(args.browser_proof_playwright_dir, "browser_proof_playwright_dir"));
  }
  if (args.browser_proof_auth_state) {
    commandArgs.push("--browser-proof-auth-state", checkedBrowserProofFile(args.browser_proof_auth_state, "browser_proof_auth_state"));
  }
  if (!live) {
    commandArgs.push("--dry-run");
  }
  commandArgs.push("--json");
  return commandArgs;
}

function runLiveLane(args) {
  if (process.env.FF5_MCP_ALLOW_LIVE !== "1") {
    throw new Error("Live lane execution is disabled. Set FF5_MCP_ALLOW_LIVE=1 in the Claude Desktop MCP server env after reviewing dry-run output.");
  }
  if (args.confirm_live_execution !== "FF5_ENABLE_LAUNCH=1") {
    throw new Error("Live lane execution requires confirm_live_execution='FF5_ENABLE_LAUNCH=1'.");
  }
  if (args.max_budget_usd === undefined || args.max_budget_usd === null) {
    throw new Error("Live lane execution requires max_budget_usd.");
  }
  const commandArgs = laneArgs(args, { live: true });
  return runFf5(commandArgs, {
    env: {
      ...process.env,
      FF5_ENABLE_LAUNCH: "1",
    },
  });
}

function validateLaneArgs(args) {
  return [
    "validate-lane-result",
    checkedEvidenceDir(requiredString(args, "evidence_dir")),
    "--lane",
    requiredString(args, "lane"),
    "--model",
    requiredString(args, "model"),
    "--json",
  ];
}

function validateProductLoopArgs(args) {
  return [
    "validate-product-loop",
    checkedEvidenceDir(requiredString(args, "evidence_dir")),
    "--target-repo",
    checkedTargetRepo(requiredString(args, "target_repo")),
    "--json",
  ];
}

function qualifyArgs(args) {
  const commandArgs = ["qualify-models"];
  if (args.evidence_root) {
    commandArgs.push("--evidence-root", checkedEvidenceDir(args.evidence_root));
  }
  if (Array.isArray(args.evidence_dirs)) {
    for (const dir of args.evidence_dirs) {
      commandArgs.push("--evidence-dir", checkedEvidenceDir(dir));
    }
  }
  if (!args.evidence_root && (!Array.isArray(args.evidence_dirs) || args.evidence_dirs.length === 0)) {
    throw new Error("ff5_qualify_models requires evidence_root or evidence_dirs.");
  }
  if (args.min_runs !== undefined && args.min_runs !== null) {
    const minRuns = Number(args.min_runs);
    if (!Number.isInteger(minRuns) || minRuns < 1 || minRuns > 20) {
      throw new Error("min_runs must be an integer from 1 to 20.");
    }
    commandArgs.push("--min-runs", String(minRuns));
  }
  commandArgs.push("--json");
  return commandArgs;
}

function runFf5(args, options = {}) {
  const result = spawnSync("./ff5", args, {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
    env: options.env || process.env,
  });
  return {
    status: result.status === 0 ? "OK" : "ERROR",
    exit_code: result.status,
    command: `./ff5 ${args.map(shellQuote).join(" ")}`,
    cwd: rootDir,
    stdout: parseJsonOrText(result.stdout),
    stderr: result.stderr || "",
  };
}

function parseJsonOrText(value) {
  const text = String(value || "").trim();
  if (!text) {
    return "";
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function requiredString(args, key) {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${key} is required`);
  }
  return value;
}

function checkedBudget(value) {
  const numeric = Number(value);
  const maxBudget = Number(process.env.FF5_MCP_MAX_BUDGET_USD || "2");
  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new Error("max_budget_usd must be a positive number.");
  }
  if (numeric > maxBudget) {
    throw new Error(`max_budget_usd ${numeric} exceeds FF5_MCP_MAX_BUDGET_USD ${maxBudget}.`);
  }
  return String(value);
}

function checkedTargetRepo(value) {
  const fullPath = checkedAbsolutePath(value, "target_repo");
  assertUnderAllowedRoots(fullPath, allowedRoots("FF5_MCP_ALLOWED_TARGET_ROOTS", defaultTargetRoots()), "target_repo");
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isDirectory()) {
    throw new Error(`target_repo must be an existing directory: ${fullPath}`);
  }
  return fullPath;
}

function checkedEvidenceDir(value) {
  const fullPath = checkedAbsolutePath(value, "evidence_dir");
  assertUnderAllowedRoots(fullPath, allowedRoots("FF5_MCP_ALLOWED_EVIDENCE_ROOTS", [
    os.tmpdir(),
    "/private/tmp",
    path.join(rootDir, "tmp"),
  ]), "evidence_dir");
  return fullPath;
}

function checkedTaskPacket(value) {
  const fullPath = path.isAbsolute(value) ? path.resolve(value) : path.resolve(rootDir, value);
  assertUnderAllowedRoots(fullPath, [path.join(rootDir, "harness", "task-packets")], "task_packet");
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    throw new Error(`task_packet must be an existing file under harness/task-packets: ${fullPath}`);
  }
  return fullPath;
}

function checkedBrowserBaseUrl(value) {
  let parsed;
  try {
    parsed = new URL(requiredValue(value, "browser_proof_base_url"));
  } catch (error) {
    throw new Error(`browser_proof_base_url must be a valid URL: ${error.message}`);
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("browser_proof_base_url must use http or https.");
  }
  const allowedHosts = splitList(process.env.FF5_MCP_ALLOWED_BROWSER_HOSTS || "localhost,127.0.0.1,::1");
  if (!allowedHosts.includes(parsed.hostname)) {
    throw new Error(`browser_proof_base_url host is not allowed: ${parsed.hostname}`);
  }
  return parsed.toString().replace(/\/$/, "");
}

function checkedBrowserRoute(value) {
  const route = requiredValue(value, "browser_proof_route");
  if (!route.startsWith("/") || route.startsWith("//") || route.includes("\0")) {
    throw new Error("browser_proof_route must be an absolute route path beginning with one slash.");
  }
  return route;
}

function checkedBrowserProofDir(value, label) {
  const fullPath = checkedBrowserProofPath(value, label);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isDirectory()) {
    throw new Error(`${label} must be an existing directory: ${fullPath}`);
  }
  return fullPath;
}

function checkedBrowserProofFile(value, label) {
  const fullPath = checkedBrowserProofPath(value, label);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    throw new Error(`${label} must be an existing file: ${fullPath}`);
  }
  return fullPath;
}

function checkedBrowserProofPath(value, label) {
  const fullPath = checkedAbsolutePath(value, label);
  assertUnderAllowedRoots(fullPath, [
    ...allowedRoots("FF5_MCP_ALLOWED_TARGET_ROOTS", defaultTargetRoots()),
    ...allowedRoots("FF5_MCP_ALLOWED_EVIDENCE_ROOTS", [
      os.tmpdir(),
      "/private/tmp",
      path.join(rootDir, "tmp"),
    ]),
  ], label);
  return fullPath;
}

function optionalStringList(value, label) {
  if (value === undefined || value === null) {
    return [];
  }
  if (typeof value === "string") {
    return value.trim() ? [value] : [];
  }
  if (!Array.isArray(value)) {
    throw new Error(`${label} must be a string or array of strings.`);
  }
  return value.map((item, index) => {
    if (typeof item !== "string" || !item.trim()) {
      throw new Error(`${label}[${index}] must be a non-empty string.`);
    }
    return item;
  });
}

function checkedAbsolutePath(value, label) {
  if (typeof value !== "string" || !path.isAbsolute(value)) {
    throw new Error(`${label} must be an absolute path.`);
  }
  return path.resolve(value);
}

function requiredValue(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} is required`);
  }
  return value.trim();
}

function allowedRoots(envName, defaults) {
  const configured = splitList(process.env[envName] || "");
  return (configured.length ? configured : defaults)
    .map((item) => path.resolve(item));
}

function defaultTargetRoots() {
  return [
    rootDir,
    path.resolve(rootDir, ".."),
    process.env.FF5_TARGET_REPO,
    process.env.AGENTOS_WORKSPACE,
  ].filter(Boolean);
}

function splitList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function assertUnderAllowedRoots(fullPath, roots, label) {
  const normalized = path.resolve(fullPath);
  if (!roots.some((root) => normalized === root || normalized.startsWith(`${root}${path.sep}`))) {
    throw new Error(`${label} is outside allowed roots: ${normalized}`);
  }
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", (line) => {
  if (!line.trim()) {
    return;
  }
  try {
    handleRequest(JSON.parse(line));
  } catch (error) {
    writeError(null, -32700, "Parse error", { message: error.message });
  }
});

rl.on("close", () => {
  log("stdio closed");
});
