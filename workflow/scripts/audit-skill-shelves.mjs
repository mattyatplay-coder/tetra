#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);
const manifestPath = path.join(workflowDir, "skill-import-manifest.json");
const frameworkDir = path.join(rootDir, ".framework");
const generatedFrameworkRefs = new Set([
  ".framework/SESSION.md",
]);

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function parseFrontmatter(text) {
  const match = text.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  const lines = match[1].split(/\r?\n/);
  const data = {};
  let currentKey = null;
  for (const line of lines) {
    const keyMatch = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (keyMatch) {
      currentKey = keyMatch[1];
      const value = keyMatch[2];
      data[currentKey] = value === ">-" || value === "|" ? "" : value.trim();
      continue;
    }
    if (currentKey && /^\s+/.test(line)) {
      data[currentKey] = `${data[currentKey]} ${line.trim()}`.trim();
    }
  }
  return data;
}

function auditSkill(entry) {
  const fullPath = path.join(rootDir, entry.path);
  const result = {
    id: entry.id,
    path: entry.path,
    status: "PASS",
    errors: [],
    warnings: [],
  };

  if (!fs.existsSync(fullPath)) {
    result.errors.push("missing file");
    result.status = "FAIL";
    return result;
  }

  const text = fs.readFileSync(fullPath, "utf8");
  const deployedShelf = path.join(rootDir, ".claude", "skills");
  if (fs.existsSync(deployedShelf)) {
    const deployedPath = path.join(deployedShelf, entry.id, "SKILL.md");
    if (!fs.existsSync(deployedPath)) {
      result.errors.push("missing deployed Claude skill copy");
    } else if (!fs.lstatSync(deployedPath).isSymbolicLink()) {
      result.errors.push("deployed Claude skill is a regular-file copy; must be a symlink to the canonical workflow source (drift-proof)");
    } else if (fs.realpathSync(deployedPath) !== fs.realpathSync(fullPath)) {
      result.errors.push(`deployed Claude skill symlink resolves to ${fs.realpathSync(deployedPath)}, not the canonical source`);
    }
  }
  const frontmatter = parseFrontmatter(text);
  const lineCount = text.split(/\r?\n/).length;
  let expectedName;
  if (fullPath.endsWith('/SKILL.md')) {
    expectedName = path.basename(path.dirname(fullPath));
  } else if (fullPath.endsWith('.md')) {
    expectedName = path.basename(fullPath, '.md');
  } else {
    expectedName = path.basename(path.dirname(fullPath));
  }

  if (!frontmatter) {
    result.errors.push("missing frontmatter");
  } else {
    if (!frontmatter.name) result.errors.push("missing name");
    if (frontmatter.name && frontmatter.name !== expectedName) {
      result.errors.push(`name ${frontmatter.name} does not match directory ${expectedName}`);
    }
    if (!frontmatter.description || frontmatter.description.length < 30) {
      result.warnings.push("description missing or too short");
    }
    if (!frontmatter.status) result.errors.push("missing status");
    if (frontmatter.status && !["working", "draft", "stub"].includes(frontmatter.status)) {
      result.errors.push(`invalid status ${frontmatter.status}`);
    }
  }

  for (const heading of ["## When to use", "## When NOT to use", "## Recipe"]) {
    if (!text.includes(heading)) {
      result.warnings.push(`missing section ${heading}`);
    }
  }

  const upstreamRefs = [...new Set((text.match(/\.framework\/[A-Za-z0-9_./:-]+/g) || []).map(normalizeFrameworkRef))].sort();
  if (upstreamRefs.length) {
    result.upstream_framework_refs = upstreamRefs;
    if (!fs.existsSync(frameworkDir)) {
      result.warnings.push(`framework refs unresolved until ./ff5 sync-framework runs: ${upstreamRefs.length}`);
    } else {
      const generatedRefs = upstreamRefs.filter((ref) => generatedFrameworkRefs.has(ref));
      const missingRefs = upstreamRefs.filter((ref) => !generatedFrameworkRefs.has(ref) && !fs.existsSync(path.join(rootDir, ref)));
      if (generatedRefs.length) {
        result.generated_framework_refs = generatedRefs;
      }
      if (missingRefs.length) {
        result.errors.push(`missing upstream framework refs: ${missingRefs.join(", ")}`);
      }
    }
  }

  if (lineCount > 500) {
    result.warnings.push(`file is ${lineCount} lines (>500)`);
  }

  result.lines = lineCount;
  result.frontmatter_status = frontmatter?.status || null;
  result.status = result.errors.length ? "FAIL" : result.warnings.length ? "WARN" : "PASS";
  return result;
}

function normalizeFrameworkRef(ref) {
  return ref.replace(/[.:,;)`]+$/g, "");
}

function print(results, manifest, asJson) {
  const report = {
    schema_version: "1.0.0",
    manifest: path.relative(rootDir, manifestPath),
    imported_count: manifest.imports.length,
    deferred_count: manifest.deferred.length,
    status: results.some((item) => item.status === "FAIL") ? "FAIL" : results.some((item) => item.status === "WARN") ? "WARN" : "PASS",
    results,
    deferred: manifest.deferred,
  };

  if (asJson) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    return report;
  }

  process.stdout.write(`${report.status} skill shelf audit\n`);
  for (const item of results) {
    const notes = [...item.errors, ...item.warnings].join("; ");
    process.stdout.write(`- ${item.status} ${item.id}: ${item.path}${notes ? ` (${notes})` : ""}\n`);
  }
  if (manifest.deferred.length) {
    process.stdout.write("Deferred shelves:\n");
    for (const item of manifest.deferred) {
      process.stdout.write(`- ${item.id}: ${item.path} - ${item.reason}\n`);
    }
  }
  return report;
}

function main() {
  const asJson = process.argv.includes("--json");
  const manifest = readJson(manifestPath);
  const results = (manifest.imports || []).map(auditSkill);
  const report = print(results, manifest, asJson);
  if (report.status === "FAIL") {
    process.exitCode = 1;
  }
}

main();
