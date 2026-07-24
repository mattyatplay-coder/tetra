#!/usr/bin/env bash
# inspect-smoke.sh — JSDOM round-trip for the /inspect overlay.
#
# Validates ONLY the payload-shape kill criterion (S18 frontmatter #3).
# Kill criteria #1 (no app breakage) and #2 (no console-error delta) require
# the manual E2E test against a real Chrome via claude-in-chrome MCP —
# unautomatable here without a headed-Chrome CI setup.
#
# Asserts after a simulated Cmd-click + note submit:
#   - window.__claudeAnnotations.length === 1
#   - all required keys present
#   - serialized payload < 4096 bytes
#   - re-injecting the overlay is a no-op (idempotency)
set -euo pipefail

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"
OVERLAY_PATH="$FRAMEWORK_DIR/scripts/inspect-overlay.js"

[ -f "$OVERLAY_PATH" ] || { echo "ERROR: $OVERLAY_PATH not found" >&2; exit 1; }

NODE_BIN=$(command -v node || true)
[ -z "$NODE_BIN" ] && { echo "ERROR: node not on PATH" >&2; exit 1; }

# Locate a JSDOM install in one of the product repos.
JSDOM_CANDIDATES=(
  "/Users/you/AgentOS/AgentOS-production/backend/node_modules"
  "/Users/you/AgentOS/AgentOS-development/backend/node_modules"
  "/Users/you/AgentOS/AgentOS-production/frontend/node_modules"
  "/Users/you/AgentOS/AgentOS-development/frontend/node_modules"
)
NODE_PATH_OVERRIDE=""
for d in "${JSDOM_CANDIDATES[@]}"; do
  if [ -d "$d/jsdom" ]; then
    NODE_PATH_OVERRIDE="$d"
    break
  fi
done

if [ -z "$NODE_PATH_OVERRIDE" ]; then
  echo "WARN: jsdom not found in any candidate node_modules dir." >&2
  echo "      Install with: cd AgentOS-production/backend && npm i -D jsdom" >&2
  echo "      Skipping smoke (exit 0 — manual E2E remains the gate)." >&2
  exit 0
fi

export NODE_PATH="$NODE_PATH_OVERRIDE"

# Hand the overlay path to node via env so we don't have to interpolate
# it into a JS string literal (cleaner + avoids quoting traps).
OVERLAY_PATH="$OVERLAY_PATH" "$NODE_BIN" -e '
const { JSDOM } = require("jsdom");
const fs = require("node:fs");

const overlay = fs.readFileSync(process.env.OVERLAY_PATH, "utf8");

// runScripts: "dangerously" lets the <script> tag execute. We control the
// overlay source — no untrusted code involved. This avoids using eval()
// (which the security hook flags).
const dom = new JSDOM(
  "<!DOCTYPE html><html><body><button id=\"target-btn\" class=\"primary\">Click me</button></body></html>",
  {
    url: "http://localhost:3000/test",
    pretendToBeVisual: true,
    runScripts: "dangerously",
  }
);

// CSS.escape polyfill if missing.
if (!dom.window.CSS) dom.window.CSS = {};
if (!dom.window.CSS.escape) {
  dom.window.CSS.escape = (s) => String(s).replace(/[^a-zA-Z0-9_-]/g, (c) => "\\\\" + c);
}

// Inject as <script> via DOM — no eval. Standard browser path.
const scriptEl = dom.window.document.createElement("script");
scriptEl.textContent = overlay;
dom.window.document.head.appendChild(scriptEl);

if (!dom.window.__claudeAnnotationsReady) {
  console.error("FAIL: __claudeAnnotationsReady not set after injection");
  process.exit(1);
}
if (!dom.window.__claudeAnnotationsVersion) {
  console.error("FAIL: __claudeAnnotationsVersion not set");
  process.exit(1);
}

// Re-inject — second <script> with same overlay. IIFE should self-detect
// and no-op.
const scriptEl2 = dom.window.document.createElement("script");
scriptEl2.textContent = overlay;
dom.window.document.head.appendChild(scriptEl2);
if (dom.window.__claudeAnnotations.length !== 0) {
  console.error("FAIL: re-injection produced stray annotations");
  process.exit(1);
}

// Simulate: Cmd+click on target. v0.2.0 reads e.metaKey directly off the
// click event — no closure state — so we just set metaKey on the
// MouseEvent and dispatch.
const win = dom.window;
const doc = win.document;
const target = doc.getElementById("target-btn");

target.dispatchEvent(new win.MouseEvent("click", {
  bubbles: true, cancelable: true,
  clientX: 50, clientY: 50,
  metaKey: true,
}));

const rootHost = doc.getElementById("claude-inspect-root");
if (!rootHost || !rootHost.shadowRoot) {
  console.error("FAIL: shadow root not found after Cmd-click");
  process.exit(1);
}
const popover = rootHost.shadowRoot.querySelector(".popover");
if (!popover) {
  console.error("FAIL: popover not rendered on Cmd-click");
  process.exit(1);
}

// Save click dispatched WITHOUT metaKey, so the capture handler skips
// it and the local Save button handler fires.
const ta = popover.querySelector("textarea");
ta.value = "smoke test note";
popover.querySelector("button.submit").click();

const annotations = win.__claudeAnnotations;
if (!Array.isArray(annotations) || annotations.length !== 1) {
  console.error("FAIL: expected exactly 1 annotation, got", annotations);
  process.exit(1);
}
const ann = annotations[0];
const required = ["ts", "category", "selector", "rect", "pageUrl", "viewport", "note"];
for (const k of required) {
  if (!(k in ann)) {
    console.error("FAIL: missing key", k, "in annotation:", ann);
    process.exit(1);
  }
}
if (ann.note !== "smoke test note") {
  console.error("FAIL: note text mismatch:", ann.note);
  process.exit(1);
}
if (ann.category !== "note") {
  console.error("FAIL: category should default to \"note\", got", ann.category);
  process.exit(1);
}
const serialized = JSON.stringify(ann);
if (serialized.length >= 4096) {
  console.error("FAIL: payload too large:", serialized.length, "bytes");
  process.exit(1);
}

console.log("PASS", "bytes=" + serialized.length, "selector=" + ann.selector);
'
