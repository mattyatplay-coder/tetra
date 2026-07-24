import { parseArgs as nodeParseArgs } from "node:util";

/**
 * Tiny shared CLI helper using Node's built-in util.parseArgs.
 * Goal: kill the repeated 30-100 line manual for-loops.
 */
export function parseCli(argv, extraOptions = {}) {
  const { values, positionals } = nodeParseArgs({
    args: argv,
    options: {
      help: { type: "boolean", short: "h" },
      json: { type: "boolean" },
      quiet: { type: "boolean" },
      "allow-nonpass": { type: "boolean" },
      live: { type: "boolean" },
      "dry-run": { type: "boolean" },
      "non-interactive": { type: "boolean" },
      "browser-proof-expect-text": { type: "string", multiple: true },
      "browser-proof-click-text": { type: "string", multiple: true },
      "browser-proof-viewport": { type: "string", multiple: true },
      model: { type: "string" },
      "evidence-dir": { type: "string" },
      "target-repo": { type: "string" },
      "task-packet": { type: "string" },
      lanes: { type: "string" },
      models: { type: "string" },
      "evidence-root": { type: "string" },
      "task-packet-dir": { type: "string" },
      "max-budget-usd": { type: "string" },
      "browser-proof-base-url": { type: "string" },
      "browser-proof-route": { type: "string" },
      "browser-proof-playwright-dir": { type: "string" },
      "browser-proof-auth-state": { type: "string" },
      lane: { type: "string" },
      require: { type: "string" },
      "schema-dir": { type: "string" },
      ...extraOptions,
    },
    allowPositionals: true,
    strict: false,
  });

  return { values, positionals };
}

export function splitList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}
