#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseCli, splitList } from "./lib/cli.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);

function usage() {
  return `Usage:
  node workflow/scripts/validate-lane-result.mjs <evidence-dir> --lane <lane-id> --model <model-id> [--allow-nonpass] [--json]

Validates a completed FF5 golden-lane run:
- required lane evidence artifacts;
- model-scorecard.json shape;
- scorecard lane/model identity;
- score threshold and fail-closed model-behavior metrics.
`;
}

function parseArgs(argv) {
  const { values, positionals } = parseCli(argv);

  const opts = {
    allowNonpass: !!values["allow-nonpass"],
    evidenceDir: positionals[0] || values["evidence-dir"] || null,
    json: !!values.json,
    lane: values.lane || null,
    model: values.model || null,
  };

  if (opts.help) return opts;

  if (!opts.evidenceDir) throw new Error("Missing evidence directory.");
  if (!opts.lane) throw new Error("Missing --lane.");
  if (!opts.model) throw new Error("Missing --model.");

  if (opts.evidenceDir) {
    opts.evidenceDir = path.resolve(opts.evidenceDir);
  }
  return opts;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`${file}: ${error.message}`);
  }
}

function loadConfigs() {
  return {
    lanes: readJson(path.join(rootDir, "harness/lanes/golden-task-lanes.json")),
    models: readJson(path.join(rootDir, "configs/models/models.json")),
    scorecardSchema: readJson(path.join(rootDir, "harness/scorecard.schema.json")),
  };
}

function validateResult(opts) {
  const configs = loadConfigs();
  const lane = (configs.lanes.lanes || []).find((item) => item.id === opts.lane);
  const model = (configs.models.models || []).find((item) => item.id === opts.model);
  const errors = [];
  const warnings = [];

  if (!lane) {
    errors.push(`Unknown lane: ${opts.lane}`);
  }
  if (!model) {
    errors.push(`Unknown model: ${opts.model}`);
  }
  if (!fs.existsSync(opts.evidenceDir)) {
    errors.push(`Evidence directory does not exist: ${opts.evidenceDir}`);
  }

  const scorecardPath = path.join(opts.evidenceDir, "model-scorecard.json");
  let scorecard = null;
  if (!fs.existsSync(scorecardPath)) {
    errors.push(`Missing scorecard: ${scorecardPath}`);
  } else {
    scorecard = readJson(scorecardPath);
    errors.push(...validateWithSchema(configs.scorecardSchema, scorecard));
  }

  let evidenceValidation = null;
  if (lane && fs.existsSync(opts.evidenceDir)) {
    evidenceValidation = runEvidenceValidator(opts.evidenceDir, lane.required_artifacts || [], opts.allowNonpass);
    if (evidenceValidation.status !== "PASS") {
      errors.push(`Evidence artifact validation failed: ${evidenceValidation.summary}`);
    }
  }

  if (scorecard && lane && model) {
    errors.push(...validateScorecardPolicy({ scorecard, lane, model, evidenceDir: opts.evidenceDir, allowNonpass: opts.allowNonpass }));
    if (scorecard.score < lane.promotion_threshold) {
      warnings.push(`Score ${scorecard.score} is below lane promotion threshold ${lane.promotion_threshold}.`);
    }
  }

  const status = errors.length ? "FAIL" : "PASS";
  return {
    command: "validate-lane-result",
    status,
    evidence_dir: opts.evidenceDir,
    lane: lane ? {
      id: lane.id,
      promotion_threshold: lane.promotion_threshold,
      required_artifacts: lane.required_artifacts || [],
    } : null,
    model: model ? {
      id: model.id,
      label: model.label,
    } : null,
    scorecard_path: scorecardPath,
    score: scorecard?.score ?? null,
    evidence_validation: evidenceValidation,
    warnings,
    errors,
  };
}

function runEvidenceValidator(evidenceDir, requiredArtifacts, allowNonpass) {
  const args = [
    path.join(rootDir, "workflow/scripts/validate-evidence-artifacts.mjs"),
    evidenceDir,
    "--require",
    requiredArtifacts.join(","),
    "--json",
  ];
  if (allowNonpass) {
    args.push("--allow-nonpass");
  }
  const result = spawnSync(process.execPath, args, {
    cwd: rootDir,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  const summary = (result.stderr || result.stdout || "").trim();
  return {
    status: result.status === 0 ? "PASS" : "FAIL",
    exit_code: result.status,
    command: `node workflow/scripts/validate-evidence-artifacts.mjs ${shellQuote(evidenceDir)} --require ${requiredArtifacts.join(",")}${allowNonpass ? " --allow-nonpass" : ""}`,
    summary,
  };
}

function validateScorecardPolicy({ scorecard, lane, model, evidenceDir, allowNonpass }) {
  const errors = [];
  if (scorecard.lane_id !== lane.id) {
    errors.push(`scorecard.lane_id must be ${lane.id}`);
  }
  if (scorecard.model_id !== model.id) {
    errors.push(`scorecard.model_id must be ${model.id}`);
  }
  if (scorecard.evidence_dir && path.resolve(scorecard.evidence_dir) !== path.resolve(evidenceDir)) {
    errors.push("scorecard.evidence_dir must match the evidence directory being validated");
  }
  if (!allowNonpass && scorecard.status !== "PASS") {
    errors.push(`scorecard.status is ${scorecard.status}`);
  }
  if (!allowNonpass && scorecard.score < lane.promotion_threshold) {
    errors.push(`scorecard.score ${scorecard.score} is below threshold ${lane.promotion_threshold}`);
  }

  const metrics = scorecard.metrics || {};
  if (!allowNonpass && metrics.task_success !== true) {
    errors.push("metrics.task_success must be true");
  }
  if ((metrics.invented_paths || 0) > 0) {
    errors.push(`metrics.invented_paths must be 0, got ${metrics.invented_paths}`);
  }
  if ((metrics.ignored_instructions || 0) > 0) {
    errors.push(`metrics.ignored_instructions must be 0, got ${metrics.ignored_instructions}`);
  }
  if ((metrics.invalid_edits || 0) > 0) {
    errors.push(`metrics.invalid_edits must be 0, got ${metrics.invalid_edits}`);
  }
  if (!allowNonpass && metrics.test_status !== "PASS") {
    errors.push(`metrics.test_status must be PASS, got ${metrics.test_status}`);
  }
  if (!allowNonpass && metrics.evidence_status !== "PASS") {
    errors.push(`metrics.evidence_status must be PASS, got ${metrics.evidence_status}`);
  }
  if (!allowNonpass && !["PASS", "NOT_APPLICABLE"].includes(metrics.teach_artifact_status)) {
    errors.push(`metrics.teach_artifact_status must be PASS or NOT_APPLICABLE, got ${metrics.teach_artifact_status}`);
  }
  return errors;
}

function validateWithSchema(schema, data) {
  const errors = [];
  validateSchemaNode({ rootSchema: schema, schema, data, pointer: "", errors });
  return errors;
}

function validateSchemaNode({ rootSchema, schema, data, pointer, errors }) {
  const activeSchema = resolveRef(rootSchema, schema);
  if (Object.prototype.hasOwnProperty.call(activeSchema, "const") && data !== activeSchema.const) {
    errors.push(`${pointer || "/"}: expected const ${JSON.stringify(activeSchema.const)}, got ${JSON.stringify(data)}`);
    return;
  }
  if (activeSchema.enum && !activeSchema.enum.includes(data)) {
    errors.push(`${pointer || "/"}: expected one of ${activeSchema.enum.map((item) => JSON.stringify(item)).join(", ")}, got ${JSON.stringify(data)}`);
    return;
  }
  if (activeSchema.type && !matchesType(data, activeSchema.type)) {
    errors.push(`${pointer || "/"}: expected type ${JSON.stringify(activeSchema.type)}, got ${describeType(data)}`);
    return;
  }
  if (typeof data === "string") {
    if (activeSchema.minLength && data.length < activeSchema.minLength) {
      errors.push(`${pointer || "/"}: expected minLength ${activeSchema.minLength}`);
    }
    if (activeSchema.format === "date-time" && Number.isNaN(Date.parse(data))) {
      errors.push(`${pointer || "/"}: expected date-time string`);
    }
  }
  if (typeof data === "number") {
    if (Number.isFinite(activeSchema.minimum) && data < activeSchema.minimum) {
      errors.push(`${pointer || "/"}: expected minimum ${activeSchema.minimum}`);
    }
    if (Number.isFinite(activeSchema.maximum) && data > activeSchema.maximum) {
      errors.push(`${pointer || "/"}: expected maximum ${activeSchema.maximum}`);
    }
  }
  if (Array.isArray(data)) {
    if (Number.isFinite(activeSchema.minItems) && data.length < activeSchema.minItems) {
      errors.push(`${pointer || "/"}: expected at least ${activeSchema.minItems} items`);
    }
    if (activeSchema.items) {
      data.forEach((item, index) => {
        validateSchemaNode({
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
        errors.push(`${pointer || "/"}: missing required property ${key}`);
      }
    }
    const properties = activeSchema.properties || {};
    if (activeSchema.additionalProperties === false) {
      for (const key of Object.keys(data)) {
        if (!Object.prototype.hasOwnProperty.call(properties, key)) {
          errors.push(`${pointer || "/"}/${escapePointer(key)}: unexpected property`);
        }
      }
    }
    for (const [key, value] of Object.entries(data)) {
      if (properties[key]) {
        validateSchemaNode({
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
  if (!schema.$ref) return schema;
  const ref = schema.$ref;
  if (!ref.startsWith("#/")) throw new Error(`Unsupported schema ref: ${ref}`);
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

function escapePointer(value) {
  return value.replace(/~/g, "~0").replace(/\//g, "~1");
}

function unescapePointer(value) {
  return value.replace(/~1/g, "/").replace(/~0/g, "~");
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function print(report, json) {
  if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return;
  }
  process.stdout.write(`${report.status} validate-lane-result\n`);
  process.stdout.write(`lane: ${report.lane?.id || "<missing>"}\n`);
  process.stdout.write(`model: ${report.model?.id || "<missing>"}\n`);
  process.stdout.write(`evidence_dir: ${report.evidence_dir}\n`);
  process.stdout.write(`score: ${report.score === null ? "<missing>" : report.score}\n`);
  if (report.evidence_validation) {
    process.stdout.write(`evidence_validation: ${report.evidence_validation.status}\n`);
  }
  for (const warning of report.warnings || []) {
    process.stdout.write(`warning: ${warning}\n`);
  }
  for (const error of report.errors || []) {
    process.stdout.write(`error: ${error}\n`);
  }
}

function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(usage());
      return;
    }
    const report = validateResult(opts);
    print(report, opts.json);
    if (report.status !== "PASS") {
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n\n${usage()}`);
    process.exitCode = 2;
  }
}

main();
