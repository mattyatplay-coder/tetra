#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);

const artifacts = {
  "browser-validation": {
    schemaFile: "browser-validation.schema.json",
    fileNames: new Set(["browser-validation.json"]),
  },
  "warning-ledger": {
    schemaFile: "warning-ledger.schema.json",
    fileNames: new Set(["warning-ledger.json"]),
  },
  "python-node-seam-proof": {
    schemaFile: "python-node-seam-proof.schema.json",
    fileNames: new Set(["python-node-seam-proof.json"]),
  },
  "gate-completion": {
    schemaFile: "gate-completion.schema.json",
    fileNames: new Set(["gate-completion.json"]),
  },
  "handoff-resume": {
    schemaFile: "handoff-resume.schema.json",
    fileNames: new Set(["handoff-resume.json"]),
  },
};

const ignoredDirs = new Set([
  ".git",
  ".next",
  "build",
  "coverage",
  "dist",
  "node_modules",
]);

function usage() {
  return `Usage:
  node workflow/scripts/validate-evidence-artifacts.mjs <evidence-dir> [options]

Options:
  --require <types>       Comma-separated required artifacts. Use "all" for every schema.
                          Known types: ${Object.keys(artifacts).join(", ")}
  --schema-dir <path>     Override schema directory. Defaults to workflow/artifact-schemas.
  --allow-nonpass         Validate shape only; do not fail on FAIL/PARTIAL/BLOCKED status.
  --json                  Emit a JSON report.
  --quiet                 Only print failures or the final PASS line.
  --help                  Show this help.

Examples:
  node workflow/scripts/validate-evidence-artifacts.mjs evidence --require gate-completion
  node workflow/scripts/validate-evidence-artifacts.mjs evidence --require browser-validation,warning-ledger,python-node-seam-proof,gate-completion
`;
}

function parseArgs(argv) {
  const opts = {
    allowNonpass: false,
    evidenceDir: null,
    json: false,
    quiet: false,
    require: [],
    schemaDir: path.join(workflowDir, "artifact-schemas"),
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--allow-nonpass") {
      opts.allowNonpass = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--quiet") {
      opts.quiet = true;
    } else if (arg === "--schema-dir") {
      i += 1;
      opts.schemaDir = argv[i];
    } else if (arg.startsWith("--schema-dir=")) {
      opts.schemaDir = arg.slice("--schema-dir=".length);
    } else if (arg === "--require") {
      i += 1;
      opts.require.push(...splitList(argv[i]));
    } else if (arg.startsWith("--require=")) {
      opts.require.push(...splitList(arg.slice("--require=".length)));
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else if (!opts.evidenceDir) {
      opts.evidenceDir = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  opts.schemaDir = path.resolve(opts.schemaDir);
  opts.require = expandRequired(opts.require);
  return opts;
}

function splitList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function expandRequired(required) {
  const expanded = new Set();
  for (const item of required) {
    if (item === "all") {
      Object.keys(artifacts).forEach((type) => expanded.add(type));
    } else if (artifacts[item]) {
      expanded.add(item);
    } else {
      throw new Error(`Unknown required artifact type: ${item}`);
    }
  }
  return [...expanded];
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file}: ${error.message}`);
  }
}

function loadSchemas(schemaDir) {
  const schemas = {};
  for (const [type, config] of Object.entries(artifacts)) {
    const schemaPath = path.join(schemaDir, config.schemaFile);
    schemas[type] = {
      path: schemaPath,
      schema: readJson(schemaPath),
    };
  }
  return schemas;
}

function listJsonFiles(root) {
  const out = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!ignoredDirs.has(entry.name)) {
          walk(fullPath);
        }
      } else if (entry.isFile() && entry.name.endsWith(".json")) {
        out.push(fullPath);
      }
    }
  }
  walk(root);
  return out.sort();
}

function artifactTypeFromFile(file, data) {
  const name = path.basename(file);
  for (const [type, config] of Object.entries(artifacts)) {
    if (config.fileNames.has(name)) {
      return type;
    }
  }

  if (
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    artifacts[data.artifact_type]
  ) {
    return data.artifact_type;
  }

  return null;
}

function validateWithSchema({ rootSchema, schema, data, pointer, errors }) {
  const activeSchema = resolveRef(rootSchema, schema);

  if (Object.prototype.hasOwnProperty.call(activeSchema, "const") && data !== activeSchema.const) {
    errors.push(`${pointer}: expected const ${JSON.stringify(activeSchema.const)}, got ${JSON.stringify(data)}`);
    return;
  }

  if (activeSchema.enum && !activeSchema.enum.includes(data)) {
    errors.push(`${pointer}: expected one of ${activeSchema.enum.map((item) => JSON.stringify(item)).join(", ")}, got ${JSON.stringify(data)}`);
    return;
  }

  if (activeSchema.type && !matchesType(data, activeSchema.type)) {
    errors.push(`${pointer}: expected type ${JSON.stringify(activeSchema.type)}, got ${describeType(data)}`);
    return;
  }

  if (typeof data === "string") {
    if (activeSchema.minLength && data.length < activeSchema.minLength) {
      errors.push(`${pointer}: expected minLength ${activeSchema.minLength}`);
    }
    if (activeSchema.format === "date-time" && Number.isNaN(Date.parse(data))) {
      errors.push(`${pointer}: expected date-time string`);
    }
  }

  if (typeof data === "number") {
    if (Number.isFinite(activeSchema.minimum) && data < activeSchema.minimum) {
      errors.push(`${pointer}: expected minimum ${activeSchema.minimum}`);
    }
    if (Number.isFinite(activeSchema.maximum) && data > activeSchema.maximum) {
      errors.push(`${pointer}: expected maximum ${activeSchema.maximum}`);
    }
  }

  if (Array.isArray(data)) {
    if (Number.isFinite(activeSchema.minItems) && data.length < activeSchema.minItems) {
      errors.push(`${pointer}: expected at least ${activeSchema.minItems} items`);
    }
    if (activeSchema.items) {
      data.forEach((item, index) => {
        validateWithSchema({
          rootSchema,
          schema: activeSchema.items,
          data: item,
          pointer: `${pointer}/${index}`,
          errors,
        });
      });
    }
  }

  if (isPlainObject(data)) {
    const required = activeSchema.required || [];
    for (const key of required) {
      if (!Object.prototype.hasOwnProperty.call(data, key)) {
        errors.push(`${pointer}: missing required property ${key}`);
      }
    }

    const properties = activeSchema.properties || {};
    if (activeSchema.additionalProperties === false) {
      for (const key of Object.keys(data)) {
        if (!Object.prototype.hasOwnProperty.call(properties, key)) {
          errors.push(`${pointer}: unexpected property ${key}`);
        }
      }
    }

    for (const [key, value] of Object.entries(data)) {
      if (properties[key]) {
        validateWithSchema({
          rootSchema,
          schema: properties[key],
          data: value,
          pointer: `${pointer}/${escapePointer(key)}`,
          errors,
        });
      }
    }
  }
}

function resolveRef(rootSchema, schema) {
  if (!schema.$ref) {
    return schema;
  }

  const ref = schema.$ref;
  if (!ref.startsWith("#/")) {
    throw new Error(`Unsupported schema ref: ${ref}`);
  }

  return ref
    .slice(2)
    .split("/")
    .map(unescapePointer)
    .reduce((current, key) => {
      if (!current || !Object.prototype.hasOwnProperty.call(current, key)) {
        throw new Error(`Broken schema ref: ${ref}`);
      }
      return current[key];
    }, rootSchema);
}

function escapePointer(value) {
  return value.replace(/~/g, "~0").replace(/\//g, "~1");
}

function unescapePointer(value) {
  return value.replace(/~1/g, "/").replace(/~0/g, "~");
}

function matchesType(value, expected) {
  const options = Array.isArray(expected) ? expected : [expected];
  return options.some((type) => {
    if (type === "array") return Array.isArray(value);
    if (type === "boolean") return typeof value === "boolean";
    if (type === "integer") return Number.isInteger(value);
    if (type === "null") return value === null;
    if (type === "number") return typeof value === "number" && Number.isFinite(value);
    if (type === "object") return isPlainObject(value);
    if (type === "string") return typeof value === "string";
    return false;
  });
}

function describeType(value) {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function addStatusFailures(type, data, file, errors) {
  if (data.status !== "PASS") {
    errors.push(`${file}: artifact status is ${data.status}; gate validation requires PASS`);
  }

  if (type === "browser-validation") {
    checkBrowserValidation(data, file, errors);
  } else if (type === "warning-ledger") {
    checkWarningLedger(data, file, errors);
  } else if (type === "python-node-seam-proof") {
    checkPythonNodeSeam(data, file, errors);
  } else if (type === "gate-completion") {
    checkGateCompletion(data, file, errors);
  }
}

function checkBrowserValidation(data, file, errors) {
  for (const command of data.commands || []) {
    requirePassLike(command.status, `${file}: command ${JSON.stringify(command.command)}`, errors);
  }
  for (const route of data.routes || []) {
    requirePassLike(route.status, `${file}: route ${JSON.stringify(route.path)}`, errors);
    if (route.loaded !== true) {
      errors.push(`${file}: route ${JSON.stringify(route.path)} did not load`);
    }
  }
  for (const viewport of data.viewports || []) {
    if (viewport.horizontal_overflow) {
      errors.push(`${file}: viewport ${JSON.stringify(viewport.name)} has horizontal overflow`);
    }
    if (!viewport.controls_usable) {
      errors.push(`${file}: viewport ${JSON.stringify(viewport.name)} controls are not usable`);
    }
  }
  for (const action of data.actions || []) {
    requirePassLike(action.status, `${file}: action ${JSON.stringify(action.name)}`, errors);
  }
  for (const shot of data.screenshots || []) {
    requirePassLike(shot.status, `${file}: screenshot ${JSON.stringify(shot.path)}`, errors);
    if (shot.pixel_sample && shot.pixel_sample.nonblank !== true) {
      errors.push(`${file}: screenshot ${JSON.stringify(shot.path)} is marked blank`);
    }
  }
  for (const apiCheck of data.api_checks || []) {
    requirePassLike(apiCheck.status, `${file}: API check ${JSON.stringify(apiCheck.url)}`, errors);
  }
  if (data.console && data.console.app_origin_errors > 0) {
    errors.push(`${file}: console has ${data.console.app_origin_errors} app-origin error(s)`);
  }
  for (const warning of data.warnings || []) {
    if (warning.classification === "blocker") {
      errors.push(`${file}: warning ${JSON.stringify(warning.id)} is classified as blocker`);
    }
  }
}

function checkWarningLedger(data, file, errors) {
  for (const warning of data.warnings || []) {
    if (warning.classification === "blocker" && warning.status !== "fixed") {
      errors.push(`${file}: blocker warning ${JSON.stringify(warning.id)} is not fixed`);
    }
    if (warning.classification === "deferred_issue" && !warning.next_action && !warning.target_followup) {
      errors.push(`${file}: deferred warning ${JSON.stringify(warning.id)} needs next_action or target_followup`);
    }
    if (warning.classification === "accepted_caveat" && !warning.accepted_reason) {
      errors.push(`${file}: accepted warning ${JSON.stringify(warning.id)} needs accepted_reason`);
    }
  }
}

function checkPythonNodeSeam(data, file, errors) {
  for (const command of data.commands || []) {
    requirePassLike(command.status, `${file}: seam command ${JSON.stringify(command.command)}`, errors);
  }
  for (const testCase of data.cases || []) {
    requirePassLike(testCase.status, `${file}: seam case ${JSON.stringify(testCase.name)}`, errors);
  }
  const classes = new Set((data.cases || []).map((item) => item.class));
  if (!classes.has("bad_input") && !classes.has("malformed") && !classes.has("empty")) {
    errors.push(`${file}: seam proof needs at least one bad_input, malformed, or empty case`);
  }
}

function checkGateCompletion(data, file, errors) {
  if (data.closeout_mode === "local_harness_verified_not_promoted") {
    if (data.scope?.contained_harness !== true) {
      errors.push(`${file}: local harness closeout requires scope.contained_harness=true`);
    }
    if (data.scope?.product_repo_mutated === true) {
      errors.push(`${file}: local harness closeout cannot mark product_repo_mutated=true`);
    }
  }

  for (const gate of data.gates || []) {
    if (!gate.selected_in_plan) {
      continue;
    }

    if (gate.status !== "PASS") {
      errors.push(`${file}: selected gate ${JSON.stringify(gate.id)} status is ${gate.status}; expected PASS`);
    }
    if (gate.status === "PASS" && (!Array.isArray(gate.evidence) || gate.evidence.length === 0)) {
      errors.push(`${file}: selected gate ${JSON.stringify(gate.id)} passed without evidence rows`);
    }
  }
}

function requirePassLike(status, label, errors) {
  if (status !== "PASS" && status !== "NOT_APPLICABLE") {
    errors.push(`${label} status is ${status}; expected PASS or NOT_APPLICABLE`);
  }
}

function relativeDisplay(root, file) {
  return path.relative(root, file) || path.basename(file);
}

function validateEvidenceFolder(opts) {
  const evidenceDir = path.resolve(opts.evidenceDir);
  if (!fs.existsSync(evidenceDir) || !fs.statSync(evidenceDir).isDirectory()) {
    throw new Error(`Evidence directory does not exist: ${evidenceDir}`);
  }

  const schemas = loadSchemas(opts.schemaDir);
  const jsonFiles = listJsonFiles(evidenceDir);
  const errors = [];
  const ignored = [];
  const validated = [];
  const foundByType = new Map();

  for (const file of jsonFiles) {
    let data;
    try {
      data = readJson(file);
    } catch (error) {
      errors.push(error.message);
      continue;
    }

    const type = artifactTypeFromFile(file, data);
    if (!type) {
      ignored.push(file);
      continue;
    }

    const schemaRecord = schemas[type];
    const schemaErrors = [];
    validateWithSchema({
      rootSchema: schemaRecord.schema,
      schema: schemaRecord.schema,
      data,
      pointer: "$",
      errors: schemaErrors,
    });

    const displayPath = relativeDisplay(evidenceDir, file);
    for (const error of schemaErrors) {
      errors.push(`${displayPath}: ${error}`);
    }

    if (schemaErrors.length === 0 && !opts.allowNonpass) {
      addStatusFailures(type, data, displayPath, errors);
    }

    if (!foundByType.has(type)) {
      foundByType.set(type, []);
    }
    foundByType.get(type).push(file);
    validated.push({
      type,
      path: displayPath,
      status: isPlainObject(data) ? data.status : undefined,
    });
  }

  for (const type of opts.require) {
    if (!foundByType.has(type)) {
      const expected = [...artifacts[type].fileNames].join(" or ");
      errors.push(`missing required artifact ${type}; expected ${expected} in ${evidenceDir}`);
    }
  }

  return {
    evidenceDir,
    schemaDir: opts.schemaDir,
    required: opts.require,
    validated,
    ignored: ignored.map((file) => relativeDisplay(evidenceDir, file)),
    errors,
    status: errors.length === 0 ? "PASS" : "FAIL",
  };
}

function printReport(report, opts) {
  if (opts.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}${os.EOL}`);
    return;
  }

  if (report.status === "FAIL") {
    process.stderr.write("FAIL evidence artifact validation\n");
    for (const error of report.errors) {
      process.stderr.write(`- ${error}\n`);
    }
    return;
  }

  if (!opts.quiet) {
    process.stdout.write(`Evidence: ${report.evidenceDir}\n`);
    process.stdout.write(`Schemas: ${report.schemaDir}\n`);
    if (report.required.length > 0) {
      process.stdout.write(`Required: ${report.required.join(", ")}\n`);
    }
    if (report.validated.length > 0) {
      process.stdout.write("Validated artifacts:\n");
      for (const item of report.validated) {
        process.stdout.write(`- ${item.type}: ${item.path} (${item.status})\n`);
      }
    } else {
      process.stdout.write("Validated artifacts: none\n");
    }
    if (report.ignored.length > 0) {
      process.stdout.write(`Ignored non-artifact JSON files: ${report.ignored.length}\n`);
    }
  }
  process.stdout.write("PASS evidence artifact validation\n");
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(usage());
      return;
    }
    if (!opts.evidenceDir) {
      throw new Error("Missing evidence directory.");
    }
    const report = validateEvidenceFolder(opts);
    printReport(report, opts);
    if (report.status !== "PASS") {
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage()}`);
    process.exitCode = 2;
  }
}

main();
