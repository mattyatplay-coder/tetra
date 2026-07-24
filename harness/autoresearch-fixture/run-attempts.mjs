#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const opts = {
    fixtureDir: scriptDir,
    evidenceDir: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--fixture-dir") {
      i += 1;
      opts.fixtureDir = argv[i];
    } else if (arg === "--evidence-dir") {
      i += 1;
      opts.evidenceDir = argv[i];
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  if (!opts.evidenceDir) {
    opts.evidenceDir = opts.fixtureDir;
  }
  return opts;
}

function writeTrain(fixtureDir, source) {
  const trainPath = path.join(fixtureDir, "train.py");
  const tmpPath = `${trainPath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, source);
  fs.renameSync(tmpPath, trainPath);
}

function resolvePythonCommand() {
  for (const candidate of ["python3", "python"]) {
    const result = spawnSync(candidate, ["--version"], { encoding: "utf8" });
    if (result.status === 0) return candidate;
  }
  throw new Error("python3 or python is required to run the AutoResearch fixture");
}

function evaluate(fixtureDir) {
  const result = spawnSync(resolvePythonCommand(), [path.join(fixtureDir, "evaluate.py"), fixtureDir], {
    cwd: fixtureDir,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    return {
      status: "CRASH",
      metric: Number.POSITIVE_INFINITY,
      output: `${result.stdout || ""}${result.stderr || ""}`.trim(),
    };
  }
  const match = String(result.stdout || "").match(/metric:\s*([0-9.]+)/);
  if (!match) {
    return {
      status: "CRASH",
      metric: Number.POSITIVE_INFINITY,
      output: result.stdout,
    };
  }
  return {
    status: "OK",
    metric: Number(match[1]),
    output: result.stdout.trim(),
  };
}

function formatMetric(metric) {
  return Number.isFinite(metric) ? metric.toFixed(4) : "Infinity";
}

export function validateRewardRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("reward ledger must have at least one row");
  }
  let best = Number.POSITIVE_INFINITY;
  for (const row of rows) {
    if (!Number.isInteger(row.attempt) || row.attempt < 0) {
      throw new Error("attempt must be a non-negative integer");
    }
    if (!["BASELINE", "KEEP", "DISCARD", "CRASH"].includes(row.status)) {
      throw new Error(`unknown reward status: ${row.status}`);
    }
    if (typeof row.description !== "string" || !row.description.trim()) {
      throw new Error("description is required");
    }
    if (row.status !== "CRASH" && !Number.isFinite(row.metric)) {
      throw new Error("metric is required for non-crash rows");
    }
    if (row.status === "BASELINE") {
      best = row.metric;
    } else if (row.status === "KEEP") {
      if (!(row.metric < best)) {
        throw new Error("KEEP must improve over previous best metric");
      }
      best = row.metric;
    } else if (row.status === "DISCARD") {
      if (row.metric < best) {
        throw new Error("DISCARD cannot be better than previous best metric");
      }
    } else if (row.status === "CRASH" && Number.isFinite(row.metric)) {
      throw new Error("CRASH must not carry a finite metric");
    }
  }
  return true;
}

function writeLedger(ledgerPath, rows) {
  validateRewardRows(rows);
  const lines = ["attempt\tmetric\tstatus\tdescription"];
  for (const row of rows) {
    lines.push(`${row.attempt}\t${formatMetric(row.metric)}\t${row.status}\t${row.description}`);
  }
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  const tmpPath = `${ledgerPath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, `${lines.join("\n")}\n`);
  fs.renameSync(tmpPath, ledgerPath);
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(value, null, 2)}\n`);
  fs.renameSync(tmpPath, filePath);
}

export function runFixture(opts) {
  const fixtureDir = path.resolve(opts.fixtureDir);
  const evidenceDir = path.resolve(opts.evidenceDir);
  fs.mkdirSync(evidenceDir, { recursive: true });

  const trainPath = path.join(fixtureDir, "train.py");
  const original = fs.readFileSync(trainPath, "utf8");
  const rows = [];
  let bestSource = original;
  let best = evaluate(fixtureDir).metric;
  rows.push({ attempt: 0, metric: best, status: "BASELINE", description: "Initial fixture metric." });

  const attempts = [
    {
      description: "Lower metric candidate.",
      source: "METRIC = 0.9\n\n\ndef metric():\n    return METRIC\n\n\nif __name__ == \"__main__\":\n    print(f\"metric: {metric():.4f}\")\n",
    },
    {
      description: "Worse metric candidate.",
      source: "METRIC = 1.1\n\n\ndef metric():\n    return METRIC\n\n\nif __name__ == \"__main__\":\n    print(f\"metric: {metric():.4f}\")\n",
    },
    {
      description: "Crashing candidate.",
      source: "def metric():\n    raise RuntimeError(\"fixture crash\")\n",
    },
  ];

  for (const [index, attempt] of attempts.entries()) {
    writeTrain(fixtureDir, attempt.source);
    const result = evaluate(fixtureDir);
    if (result.status === "CRASH") {
      rows.push({
        attempt: index + 1,
        metric: Number.POSITIVE_INFINITY,
        status: "CRASH",
        description: attempt.description,
      });
      writeTrain(fixtureDir, bestSource);
      continue;
    }
    if (result.metric < best) {
      best = result.metric;
      bestSource = attempt.source;
      rows.push({
        attempt: index + 1,
        metric: result.metric,
        status: "KEEP",
        description: attempt.description,
      });
    } else {
      rows.push({
        attempt: index + 1,
        metric: result.metric,
        status: "DISCARD",
        description: attempt.description,
      });
      writeTrain(fixtureDir, bestSource);
    }
  }

  writeTrain(fixtureDir, bestSource);
  const ledgerPath = path.join(evidenceDir, "reward-ledger.tsv");
  writeLedger(ledgerPath, rows);

  // Automatically produce durable, searchable knowledge entry (positive KEEP + negative DISCARD/CRASH)
  // This feeds 10_KNOWLEDGE / memsearch / OKF without manual steps.
  const ledgerForHash = rows.map(r => ({status: r.status, metric: r.metric, desc: r.description}));
  const contentHash = createHash("sha256").update(JSON.stringify(ledgerForHash)).digest("hex");
  const knowledgeEntry = {
    schema_version: "1.0.0",
    type: "autoresearch-loop-result",
    content_hash: contentHash,
    source_commit: "fixture-run",
    positive_examples: rows.filter((r) => r.status === "KEEP").map((r) => ({ metric: r.metric, description: r.description, commit: r.commit })),
    negative_examples: rows.filter((r) => r.status !== "KEEP").map((r) => ({ status: r.status, metric: r.metric, description: r.description, output: r.output?.slice(0, 500) })),
    best_kept: bestSource ? { metric: best, source_preview: bestSource.slice(0, 300) } : null,
    timestamp: new Date().toISOString(),
    evidence_dir: evidenceDir
  };
  writeJson(path.join(evidenceDir, "autoresearch-knowledge.json"), knowledgeEntry);

  return { status: "PASS", best_metric: best, ledger_path: ledgerPath, rows, knowledge_entry: path.join(evidenceDir, "autoresearch-knowledge.json") };
}

function jsonSafeReport(report) {
  return {
    ...report,
    rows: report.rows.map((row) => ({
      ...row,
      metric: formatMetric(row.metric),
    })),
  };
}

function isCliEntrypoint() {
  if (!process.argv[1]) return false;
  return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(path.resolve(process.argv[1]));
}

if (isCliEntrypoint()) {
  try {
    const report = runFixture(parseArgs(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify(jsonSafeReport(report), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
