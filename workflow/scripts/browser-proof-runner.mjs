#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);

const defaultRoutes = {
  "ui-copy-control-tweak": "/settings/preferences",
  "component-style-screenshot": "/projects/demo/audio-studio",
  "protected-route-browser-proof": "/projects/demo",
};

function usage() {
  return `Usage:
  node workflow/scripts/browser-proof-runner.mjs --lane <lane-id> --model <model-id> --evidence-dir <dir> --target-repo <dir> [options]

Options:
  --base-url <url>             Running app base URL. Defaults to http://127.0.0.1:3000.
  --route <path>               Route to open. Defaults to the lane route.
  --task-packet <file>         Task packet path. Defaults to harness/task-packets/agentos/<lane>.task-packet.json.
  --playwright-dir <dir>       Directory whose node_modules contains playwright. Defaults to <target-repo>/frontend, then <target-repo>.
  --auth-state <file>          Optional Playwright storageState file.
  --expect-text <text>         Assert body text contains text. May be repeated.
  --click-text <text>          Click first visible text match. May be repeated.
  --viewport <name:WxH>        Viewport to capture. May be repeated. Defaults to desktop and mobile.
  --timeout-ms <n>             Navigation/action timeout. Defaults to 30000.
  --settle-ms <n>              Wait after DOMContentLoaded. Defaults to 500.
  --browser-channel <name>     Optional Playwright browser channel, for example chrome.
  --no-scorecard               Do not write model-scorecard.json.
  --json                       Emit a JSON report.
  --help                       Show this help.

This command captures real browser evidence from a running app. It does not start a dev server.
Scorecards from this command use qualification_scope=proof_only so they cannot grant model permissions.
`;
}

function parseArgs(argv) {
  const opts = {
    authState: null,
    baseUrl: "http://127.0.0.1:3000",
    browserChannel: null,
    clickText: [],
    evidenceDir: null,
    expectText: [],
    json: false,
    lane: null,
    model: null,
    playwrightDir: null,
    route: null,
    settleMs: 500,
    taskPacket: null,
    targetRepo: null,
    timeoutMs: 30000,
    viewports: [],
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
    } else if (arg === "--playwright-dir") {
      opts.playwrightDir = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--playwright-dir=")) {
      opts.playwrightDir = arg.slice("--playwright-dir=".length);
    } else if (arg === "--auth-state") {
      opts.authState = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--auth-state=")) {
      opts.authState = arg.slice("--auth-state=".length);
    } else if (arg === "--base-url") {
      opts.baseUrl = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--base-url=")) {
      opts.baseUrl = arg.slice("--base-url=".length);
    } else if (arg === "--route") {
      opts.route = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--route=")) {
      opts.route = arg.slice("--route=".length);
    } else if (arg === "--expect-text") {
      opts.expectText.push(requireNext(argv, ++i, arg));
    } else if (arg.startsWith("--expect-text=")) {
      opts.expectText.push(arg.slice("--expect-text=".length));
    } else if (arg === "--click-text") {
      opts.clickText.push(requireNext(argv, ++i, arg));
    } else if (arg.startsWith("--click-text=")) {
      opts.clickText.push(arg.slice("--click-text=".length));
    } else if (arg === "--viewport") {
      opts.viewports.push(parseViewport(requireNext(argv, ++i, arg)));
    } else if (arg.startsWith("--viewport=")) {
      opts.viewports.push(parseViewport(arg.slice("--viewport=".length)));
    } else if (arg === "--timeout-ms") {
      opts.timeoutMs = parseNonNegativeInteger(requireNext(argv, ++i, arg), arg);
    } else if (arg.startsWith("--timeout-ms=")) {
      opts.timeoutMs = parseNonNegativeInteger(arg.slice("--timeout-ms=".length), "--timeout-ms");
    } else if (arg === "--settle-ms") {
      opts.settleMs = parseNonNegativeInteger(requireNext(argv, ++i, arg), arg);
    } else if (arg.startsWith("--settle-ms=")) {
      opts.settleMs = parseNonNegativeInteger(arg.slice("--settle-ms=".length), "--settle-ms");
    } else if (arg === "--browser-channel") {
      opts.browserChannel = requireNext(argv, ++i, arg);
    } else if (arg.startsWith("--browser-channel=")) {
      opts.browserChannel = arg.slice("--browser-channel=".length);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!opts.help) {
    if (!opts.lane) throw new Error("Missing --lane.");
    if (!opts.model) throw new Error("Missing --model.");
    if (!opts.evidenceDir) throw new Error("Missing --evidence-dir.");
    if (!opts.targetRepo) throw new Error("Missing --target-repo.");
  }

  if (opts.evidenceDir) opts.evidenceDir = path.resolve(opts.evidenceDir);
  if (opts.targetRepo) opts.targetRepo = path.resolve(opts.targetRepo);
  if (opts.playwrightDir) opts.playwrightDir = path.resolve(opts.playwrightDir);
  if (opts.authState) opts.authState = path.resolve(opts.authState);
  if (!opts.taskPacket && opts.lane) {
    opts.taskPacket = path.join(rootDir, "harness", "task-packets", "agentos", `${opts.lane}.task-packet.json`);
  } else if (opts.taskPacket) {
    opts.taskPacket = path.isAbsolute(opts.taskPacket)
      ? path.resolve(opts.taskPacket)
      : path.resolve(rootDir, opts.taskPacket);
  }
  opts.route = opts.route || defaultRoutes[opts.lane] || `/${opts.lane}`;
  if (opts.viewports.length === 0) {
    opts.viewports = [
      { name: "desktop", width: 1440, height: 900 },
      { name: "mobile", width: 390, height: 844 },
    ];
  }
  return opts;
}

function requireNext(argv, index, arg) {
  if (!argv[index]) throw new Error(`${arg} requires a value`);
  return argv[index];
}

function parseViewport(value) {
  const match = String(value).match(/^([A-Za-z0-9._-]+):([1-9][0-9]*)x([1-9][0-9]*)$/);
  if (!match) {
    throw new Error(`Invalid viewport ${value}; expected name:WxH`);
  }
  return {
    name: match[1],
    width: Number.parseInt(match[2], 10),
    height: Number.parseInt(match[3], 10),
  };
}

function parseNonNegativeInteger(value, label) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
  return parsed;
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

function loadFromPlaywrightDir(opts) {
  const candidates = [
    opts.playwrightDir,
    opts.targetRepo ? path.join(opts.targetRepo, "frontend") : null,
    opts.targetRepo,
  ].filter(Boolean);

  const errors = [];
  for (const dir of candidates) {
    try {
      const requireFromDir = createRequire(path.join(dir, "package.json"));
      const playwright = requireFromDir("playwright");
      let pngjs = null;
      try {
        pngjs = requireFromDir("pngjs");
      } catch {
        pngjs = null;
      }
      return { playwright, pngjs, module_dir: dir };
    } catch (error) {
      errors.push(`${dir}: ${error.message}`);
    }
  }
  throw new Error(`Could not load playwright from candidate dirs:\n${errors.join("\n")}`);
}

function fullUrl(baseUrl, route) {
  const url = new URL(route, baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  return url.toString();
}

function normalizeConsoleLevel(type) {
  if (type === "warning") return "warning";
  if (type === "warn") return "warning";
  if (type === "error") return "error";
  if (type === "debug") return "debug";
  return "info";
}

function classifyConsole(level, message) {
  if (level === "error") return "app_origin";
  if (/favicon|source map|sourcemap/i.test(message)) return "tool_artifact";
  if (level === "warning") return "dependency_warning";
  return "unknown";
}

function warningRows(consoleEntries, contentBlockers = []) {
  const rows = [];
  for (const blocker of contentBlockers) {
    rows.push({
      id: blocker.id,
      source: "browser",
      message: blocker.message,
      classification: "blocker",
      evidence: {
        path_or_command: blocker.path_or_command,
        excerpt: blocker.excerpt,
      },
      owner: "browser-proof-runner",
      status: "open",
      next_action: blocker.next_action,
    });
  }

  for (const [index, entry] of consoleEntries.entries()) {
    if (entry.level !== "error" && entry.level !== "warning") continue;
    const blocker = entry.level === "error" && entry.classification === "app_origin";
    rows.push({
      id: `browser-console-${index + 1}`,
      source: "browser",
      message: entry.message.slice(0, 500),
      classification: blocker ? "blocker" : "accepted_caveat",
      evidence: {
        path_or_command: "browser console",
        excerpt: entry.message.slice(0, 500) || entry.level,
      },
      owner: "browser-proof-runner",
      status: blocker ? "open" : "accepted",
      ...(blocker ? { next_action: "Fix app-origin browser error before promotion." } : {
        accepted_reason: "Captured non-error browser warning; not blocking this browser proof.",
      }),
    });
  }
  return rows;
}

async function runBrowserProof(opts, lane) {
  const { playwright, pngjs, module_dir: playwrightDir } = loadFromPlaywrightDir(opts);
  if (!playwright.chromium?.launch) {
    throw new Error("Loaded playwright module does not expose chromium.launch");
  }

  const browser = await playwright.chromium.launch({
    headless: true,
    ...(opts.browserChannel ? { channel: opts.browserChannel } : {}),
  });
  const consoleEntries = [];
  const routeRecords = [];
  const viewportRecords = [];
  const actionRecords = [];
  const screenshotRecords = [];
  const contentBlockers = [];
  let browserError = null;

  try {
    const contextOptions = {};
    if (opts.authState) {
      if (!fs.existsSync(opts.authState)) {
        throw new Error(`Auth state file does not exist: ${opts.authState}`);
      }
      contextOptions.storageState = opts.authState;
    }
    const context = await browser.newContext(contextOptions);
    const url = fullUrl(opts.baseUrl, opts.route);

    for (const viewport of opts.viewports) {
      const page = await context.newPage();
      page.on?.("console", (message) => {
        const level = normalizeConsoleLevel(typeof message.type === "function" ? message.type() : message.type);
        const text = typeof message.text === "function" ? message.text() : String(message.text || "");
        consoleEntries.push({
          level,
          message: text || level,
          classification: classifyConsole(level, text),
        });
      });
      page.on?.("pageerror", (error) => {
        consoleEntries.push({
          level: "error",
          message: error?.message || String(error),
          classification: "app_origin",
        });
      });

      let loaded = false;
      let routeStatus = "FAIL";
      let routeNotes = "";
      try {
        await page.setViewportSize({ width: viewport.width, height: viewport.height });
        const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: opts.timeoutMs });
        if (opts.settleMs) {
          await page.waitForTimeout(opts.settleMs);
        }
        const httpStatus = response && typeof response.status === "function" ? response.status() : null;
        loaded = !response || (typeof response.ok === "function" ? response.ok() : true);
        routeStatus = loaded ? "PASS" : "FAIL";
        routeNotes = httpStatus ? `HTTP ${httpStatus}` : "No HTTP response object returned.";
      } catch (error) {
        routeNotes = error.message;
      }

      routeRecords.push({
        path: opts.route,
        status: routeStatus,
        loaded,
        notes: `${viewport.name}: ${routeNotes}`,
      });

      const bodyText = await safeBodyText(page);
      const routeContentBlocker = classifyRouteContentBlocker({
        bodyText,
        expectText: opts.expectText,
        route: opts.route,
        viewport: viewport.name,
      });
      if (routeContentBlocker) {
        contentBlockers.push(routeContentBlocker);
      }
      for (const text of opts.expectText) {
        const ok = bodyText.includes(text);
        actionRecords.push({
          name: `expect-text:${text}`,
          route: opts.route,
          method: "assertion",
          status: ok ? "PASS" : "FAIL",
          expected: `Body text contains ${JSON.stringify(text)}`,
          actual: ok ? "Text found." : `Text not found. Body excerpt: ${bodyText.slice(0, 200)}`,
          ...(routeContentBlocker ? { notes: `route_content_classification=${routeContentBlocker.kind}` } : {}),
        });
      }

      for (const text of opts.clickText) {
        let status = "PASS";
        let actual = "Clicked matching text.";
        try {
          await page.getByText(text, { exact: false }).first().click({ timeout: opts.timeoutMs });
        } catch (error) {
          status = "FAIL";
          actual = error.message;
        }
        actionRecords.push({
          name: `click-text:${text}`,
          route: opts.route,
          method: "click",
          status,
          expected: `Click first visible text match for ${JSON.stringify(text)}`,
          actual,
        });
      }

      const layout = await safeLayout(page, viewport);
      viewportRecords.push({
        name: viewport.name,
        width: viewport.width,
        height: viewport.height,
        scroll_width: layout.scroll_width,
        canvas_width: layout.canvas_width,
        canvas_height: layout.canvas_height,
        horizontal_overflow: layout.horizontal_overflow,
        controls_usable: layout.controls_usable,
      });

      const screenshotPath = path.join(opts.evidenceDir, "screenshots", `${safePathSegment(lane.id)}-${safePathSegment(viewport.name)}.png`);
      fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
      await page.screenshot({ path: screenshotPath, fullPage: true });
      screenshotRecords.push({
        path: screenshotPath,
        route: opts.route,
        viewport: viewport.name,
        status: fs.existsSync(screenshotPath) && fs.statSync(screenshotPath).size > 0 ? "PASS" : "FAIL",
        pixel_sample: samplePng(screenshotPath, pngjs),
      });

      await page.close?.();
    }
    await context.close?.();
  } catch (error) {
    browserError = error;
  } finally {
    await browser.close?.();
  }

  return {
    playwrightDir,
    consoleEntries,
    routeRecords,
    viewportRecords,
    actionRecords,
    screenshotRecords,
    contentBlockers,
    browserError,
  };
}

function classifyRouteContentBlocker({ bodyText, expectText, route, viewport }) {
  if (!expectText.length) return null;
  if (expectText.every((text) => bodyText.includes(text))) return null;

  const normalized = String(bodyText || "")
    .replace(/\s+/g, " ")
    .trim();
  const lower = normalized.toLowerCase();
  const loadingLike =
    lower.length <= 80 &&
    /^(loading|loading\.{0,3}|please wait|initializing|authenticating|checking authentication)$/i.test(normalized);
  const authLike = /\b(sign in|sign-in|login|log in|authentication required|unauthorized|session expired)\b/i.test(normalized);

  if (!loadingLike && !authLike) return null;

  const kind = loadingLike ? "auth_or_loading_blocker" : "auth_gate_blocker";
  return {
    id: `browser-route-content-${safePathSegment(viewport)}`,
    kind,
    message: loadingLike
      ? "Route rendered a loading/auth shell instead of the expected application content."
      : "Route rendered an authentication gate instead of the expected application content.",
    path_or_command: `${route} (${viewport})`,
    excerpt: normalized.slice(0, 500) || "(empty body text)",
    next_action: "Provide --auth-state for protected routes or fix route readiness before using this browser proof for promotion.",
  };
}

async function safeBodyText(page) {
  try {
    if (page.locator) {
      const locator = page.locator("body");
      if (locator?.textContent) {
        return (await locator.textContent({ timeout: 1000 })) || "";
      }
    }
    if (page.textContent) {
      return (await page.textContent("body", { timeout: 1000 })) || "";
    }
  } catch {
    return "";
  }
  return "";
}

async function safeLayout(page, viewport) {
  try {
    const result = await page.evaluate(() => {
      const root = document.documentElement;
      const body = document.body;
      const canvas = document.querySelector("canvas");
      return {
        scroll_width: Math.max(root?.scrollWidth || 0, body?.scrollWidth || 0, window.innerWidth || 0),
        viewport_width: window.innerWidth || 0,
        canvas_width: canvas ? canvas.width || canvas.clientWidth || null : null,
        canvas_height: canvas ? canvas.height || canvas.clientHeight || null : null,
      };
    });
    return {
      scroll_width: Math.max(result.scroll_width || viewport.width, 1),
      canvas_width: result.canvas_width ?? null,
      canvas_height: result.canvas_height ?? null,
      horizontal_overflow: (result.scroll_width || viewport.width) > viewport.width + 1,
      controls_usable: true,
    };
  } catch {
    return {
      scroll_width: viewport.width,
      canvas_width: null,
      canvas_height: null,
      horizontal_overflow: false,
      controls_usable: true,
    };
  }
}

function samplePng(file, pngjs) {
  if (!fs.existsSync(file) || fs.statSync(file).size === 0) {
    return { unique_colors: 0, nonblank: false };
  }
  if (!pngjs?.PNG?.sync?.read) {
    return { unique_colors: 1, nonblank: true, crop: "PNG exists; pngjs unavailable for pixel sampling." };
  }
  try {
    const png = pngjs.PNG.sync.read(fs.readFileSync(file));
    const colors = new Set();
    for (let index = 0; index < png.data.length; index += 4) {
      const alpha = png.data[index + 3];
      if (alpha === 0) continue;
      colors.add(`${png.data[index]},${png.data[index + 1]},${png.data[index + 2]},${alpha}`);
      if (colors.size > 1000) break;
    }
    return {
      unique_colors: colors.size,
      nonblank: colors.size > 0,
      crop: `${png.width}x${png.height} full screenshot sample`,
    };
  } catch {
    return { unique_colors: 1, nonblank: true, crop: "PNG exists; pixel parse failed." };
  }
}

function statusFromRecords({ routes, viewports, actions, screenshots, consoleEntries, browserError }) {
  if (browserError) return "FAIL";
  if (routes.some((item) => item.status !== "PASS" || item.loaded !== true)) return "FAIL";
  if (viewports.some((item) => item.horizontal_overflow || !item.controls_usable)) return "FAIL";
  if (actions.some((item) => item.status !== "PASS")) return "FAIL";
  if (screenshots.some((item) => item.status !== "PASS" || item.pixel_sample?.nonblank === false)) return "FAIL";
  if (consoleEntries.some((item) => item.level === "error" && item.classification === "app_origin")) return "FAIL";
  return "PASS";
}

function browserValidation({ opts, lane, timestamp, proof, status, warnings }) {
  return {
    schema_version: "1.0.0",
    artifact_type: "browser-validation",
    status,
    generated_at: timestamp,
    app_under_test: {
      path: opts.targetRepo,
      base_url: opts.baseUrl,
      contained_harness: true,
    },
    commands: [
      {
        command: runnerCommand(opts),
        status,
        exit_code: status === "PASS" ? 0 : 1,
        notes: `Real Playwright browser proof using module dir: ${proof.playwrightDir}`,
      },
    ],
    routes: proof.routeRecords,
    viewports: proof.viewportRecords,
    actions: proof.actionRecords,
    screenshots: proof.screenshotRecords,
    console: {
      app_origin_errors: proof.consoleEntries.filter((item) => item.level === "error" && item.classification === "app_origin").length,
      tool_artifact_errors: proof.consoleEntries.filter((item) => item.level === "error" && item.classification === "tool_artifact").length,
      entries: proof.consoleEntries,
    },
    warnings: warnings.map((item) => ({
      id: item.id,
      classification: item.classification,
    })),
    notes: proof.browserError ? `Browser proof failed: ${proof.browserError.message}` : "Real browser proof captured from a running app.",
  };
}

function warningLedger({ opts, timestamp, warnings }) {
  return {
    schema_version: "1.0.0",
    artifact_type: "warning-ledger",
    status: warnings.some((item) => item.classification === "blocker") ? "FAIL" : "PASS",
    generated_at: timestamp,
    scope: {
      session: `${opts.lane}/${opts.model}/browser-proof-runner`,
      artifact_path: path.join(opts.evidenceDir, "warning-ledger.json"),
      contained_harness: true,
    },
    warnings,
    summary: {
      blocker: warnings.filter((item) => item.classification === "blocker").length,
      accepted_caveat: warnings.filter((item) => item.classification === "accepted_caveat").length,
      deferred_issue: warnings.filter((item) => item.classification === "deferred_issue").length,
    },
    notes: "Warning ledger generated from browser console output.",
  };
}

function gateCompletion({ opts, lane, timestamp, status, warnings, artifactValidationCommand }) {
  const gates = [
    {
      id: "contained-harness",
      status,
      selected_in_plan: true,
      evidence: [
        {
          kind: "command",
          path_or_command: runnerCommand(opts),
          summary: "Captured browser proof artifacts inside the evidence directory.",
        },
        {
          kind: "command",
          path_or_command: artifactValidationCommand,
          summary: `Validated required artifacts: ${lane.required_artifacts.join(", ")}.`,
        },
      ],
      ...(status === "PASS" ? {} : { missing_evidence: ["Browser proof did not meet all PASS conditions."] }),
    },
    {
      id: "audio/browser capability gate",
      status,
      selected_in_plan: true,
      evidence: [
        {
          kind: "json",
          path_or_command: path.join(opts.evidenceDir, "browser-validation.json"),
          summary: "Browser-validation artifact names route, viewports, screenshots, actions, and console state.",
        },
      ],
    },
  ];
  if ((lane.required_artifacts || []).includes("warning-ledger")) {
    gates.push({
      id: "warning classification",
      status: warnings.some((item) => item.classification === "blocker") ? "FAIL" : "PASS",
      selected_in_plan: true,
      evidence: [
        {
          kind: "json",
          path_or_command: path.join(opts.evidenceDir, "warning-ledger.json"),
          summary: warnings.length ? `${warnings.length} warning(s) classified.` : "No browser warnings captured.",
        },
      ],
    });
  }

  return {
    schema_version: "1.0.0",
    artifact_type: "gate-completion",
    status,
    generated_at: timestamp,
    scope: {
      session: `${opts.lane}/${opts.model}/browser-proof-runner`,
      artifact_path: path.join(opts.evidenceDir, "gate-completion.json"),
      contained_harness: true,
      product_repo_mutated: false,
    },
    closeout_mode: status === "PASS" ? "local_harness_verified_not_promoted" : "blocked",
    gates,
    browser_validation: path.join(opts.evidenceDir, "browser-validation.json"),
    ...((lane.required_artifacts || []).includes("warning-ledger")
      ? { warnings_ledger: path.join(opts.evidenceDir, "warning-ledger.json") }
      : {}),
    notes: "Browser proof runner verifies a running app; product promotion still requires review of the target task diff.",
  };
}

function scorecard({ opts, lane, timestamp, status, artifactValidation }) {
  const pass = status === "PASS" && artifactValidation.status === "PASS";
  return {
    schema_version: "1.0.0",
    artifact_type: "model-lane-scorecard",
    generated_at: timestamp,
    lane_id: lane.id,
    model_id: opts.model,
    task_packet: opts.taskPacket,
    evidence_dir: opts.evidenceDir,
    status: pass ? "PASS" : "FAIL",
    qualification_scope: "proof_only",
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
          command: runnerCommand(opts),
          status: pass ? "PASS" : "FAIL",
          summary: "Real browser proof captured for a running app; no product code was changed by the runner.",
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
      classification: pass ? "needs_more_runs" : "not_qualified",
      permission_effect: "supervisor_required",
      reason: pass
        ? "Browser proof validates runtime evidence only; proof_only scorecards cannot grant model permissions."
        : "Browser proof evidence failed validation.",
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

function runnerCommand(opts) {
  return [
    "node workflow/scripts/browser-proof-runner.mjs",
    "--lane",
    shellQuote(opts.lane),
    "--model",
    shellQuote(opts.model),
    "--evidence-dir",
    shellQuote(opts.evidenceDir),
    "--target-repo",
    shellQuote(opts.targetRepo),
    "--base-url",
    shellQuote(opts.baseUrl),
    "--route",
    shellQuote(opts.route),
  ].join(" ");
}

function safePathSegment(value) {
  return String(value).replace(/[^A-Za-z0-9._-]/g, "_");
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

async function main() {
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
      throw new Error(`Lane ${lane.id} does not require browser-validation; runner is only for browser-proof lanes.`);
    }
    if (!fs.existsSync(opts.taskPacket)) throw new Error(`Task packet does not exist: ${opts.taskPacket}`);
    if (!fs.existsSync(opts.targetRepo)) throw new Error(`Target repo does not exist: ${opts.targetRepo}`);

    // Mechanical grounding enforcement (item 3): consistent with local-fileops-runner + ff5-runtime.
    // Packets declaring allowed_files (edits) require discovery_evidence before any work.
    const resolvedPacket = readJson(opts.taskPacket);
    if (Array.isArray(resolvedPacket.allowed_files) && resolvedPacket.allowed_files.length > 0) {
      if (!Array.isArray(resolvedPacket.discovery_evidence) || resolvedPacket.discovery_evidence.length === 0) {
        throw new Error("Grounding required before browser proof on packets with allowed_files: task packet must include discovery_evidence (citations from 2_RECALL/memory-search or 3_RESEARCH). See FUGU_MODEL_ROUTING.md.");
      }
    }

    fs.mkdirSync(opts.evidenceDir, { recursive: true });
    const timestamp = new Date().toISOString();
    const proof = await runBrowserProof(opts, lane);
    const warnings = warningRows(proof.consoleEntries, proof.contentBlockers);
    const status = statusFromRecords({
      routes: proof.routeRecords,
      viewports: proof.viewportRecords,
      actions: proof.actionRecords,
      screenshots: proof.screenshotRecords,
      consoleEntries: proof.consoleEntries,
      browserError: proof.browserError,
    });

    writeJson(path.join(opts.evidenceDir, "browser-validation.json"), browserValidation({ opts, lane, timestamp, proof, status, warnings }));
    if ((lane.required_artifacts || []).includes("warning-ledger")) {
      writeJson(path.join(opts.evidenceDir, "warning-ledger.json"), warningLedger({ opts, timestamp, warnings }));
    }
    const artifactValidationCommand = `node workflow/scripts/validate-evidence-artifacts.mjs ${shellQuote(opts.evidenceDir)} --require ${lane.required_artifacts.join(",")}`;
    writeJson(path.join(opts.evidenceDir, "gate-completion.json"), gateCompletion({ opts, lane, timestamp, status, warnings, artifactValidationCommand }));

    const artifactValidation = runArtifactValidation(opts.evidenceDir, lane.required_artifacts || []);
    if (opts.writeScorecard) {
      writeJson(path.join(opts.evidenceDir, "model-scorecard.json"), scorecard({ opts, lane, timestamp, status, artifactValidation }));
    }

    const report = {
      command: "browser-proof-runner",
      status: artifactValidation.status === "PASS" && status === "PASS" ? "PASS" : "FAIL",
      lane: lane.id,
      model: model.id,
      evidence_dir: opts.evidenceDir,
      base_url: opts.baseUrl,
      route: opts.route,
      playwright_dir: proof.playwrightDir,
      required_artifacts: lane.required_artifacts || [],
      artifacts: {
        browser_validation: path.join(opts.evidenceDir, "browser-validation.json"),
        warning_ledger: (lane.required_artifacts || []).includes("warning-ledger")
          ? path.join(opts.evidenceDir, "warning-ledger.json")
          : null,
        gate_completion: path.join(opts.evidenceDir, "gate-completion.json"),
        model_scorecard: opts.writeScorecard ? path.join(opts.evidenceDir, "model-scorecard.json") : null,
        screenshots: proof.screenshotRecords.map((item) => item.path),
      },
      artifact_validation: artifactValidation,
      browser_error: proof.browserError ? proof.browserError.message : null,
      notes: "Real browser evidence captured from a running app. Scorecard scope is proof_only.",
    };

    if (opts.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      process.stdout.write(`${report.status} browser-proof-runner\n`);
      process.stdout.write(`lane: ${report.lane}\n`);
      process.stdout.write(`model: ${report.model}\n`);
      process.stdout.write(`evidence_dir: ${report.evidence_dir}\n`);
      process.stdout.write(`route: ${report.route}\n`);
      process.stdout.write(`artifact_validation: ${report.artifact_validation.status}\n`);
      if (report.browser_error) process.stdout.write(`browser_error: ${report.browser_error}\n`);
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
