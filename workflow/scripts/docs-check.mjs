#!/usr/bin/env node
// docs-check — doc-surface drift detector (wishlist W3, minimal version).
// The SOP is the source of truth; this fails loud when the other doc surfaces
// or the manifest disagree with reality. Full doc *generation* from the SOP is
// the named upgrade path.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workflowDir = path.dirname(scriptDir);
const rootDir = path.dirname(workflowDir);

const docSurfaces = [
  "workflow/WORKFLOW_SOP.md",
  "workflow/SESSION_CHECKLIST.md",
  "workflow/README.md",
  "CLAUDE.md",
];

const errors = [];

function read(rel) {
  return fs.readFileSync(path.join(rootDir, rel), "utf8");
}

// 1. Every N_STAGE/... reference in a doc surface must resolve on disk:
//    workflow/<ref>.md, workflow/<ref>/SKILL.md, or a directory prefix of a
//    real path (docs sometimes name a subfolder like 7_REVIEW/frontend).
function resolvesOnDisk(ref) {
  const base = path.join(rootDir, "workflow", ref);
  return fs.existsSync(`${base}.md`) || fs.existsSync(path.join(base, "SKILL.md")) || fs.existsSync(base);
}

for (const surface of docSurfaces) {
  const text = read(surface);
  const refs = new Set(text.match(/\b\d+_[A-Z]+\/[a-z0-9][a-z0-9/-]*/g) || []);
  for (const ref of refs) {
    if (resolvesOnDisk(ref)) continue;
    // Trailing prose fragments: accept if any shorter prefix (dropping last
    // segment) resolves AND the full ref resolves nowhere. Only the full ref
    // counts — a dangling skill name is exactly the drift we want to catch.
    errors.push(`${surface}: reference "${ref}" does not resolve under workflow/`);
  }
}

// 2. Every manifest import must be routed by the SOP or the checklist.
const manifest = JSON.parse(read("workflow/skill-import-manifest.json"));
const routingText = read("workflow/WORKFLOW_SOP.md") + read("workflow/SESSION_CHECKLIST.md");
for (const entry of manifest.imports || []) {
  const word = new RegExp(`\\b${entry.id.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&")}\\b`);
  if (!word.test(routingText)) {
    errors.push(`manifest import "${entry.id}" is not referenced by the SOP or the checklist (routed nowhere)`);
  }
}

// 3. Every numbered stage directory must be mentioned in the SOP.
const sop = read("workflow/WORKFLOW_SOP.md");
const stageDirs = fs.readdirSync(path.join(rootDir, "workflow")).filter((name) => /^\d+_[A-Z]/.test(name));
for (const dir of stageDirs) {
  if (!sop.includes(dir)) {
    errors.push(`stage directory workflow/${dir}/ is never mentioned in WORKFLOW_SOP.md`);
  }
}

if (errors.length) {
  process.stdout.write(`FAIL docs-check (${errors.length} drift finding${errors.length === 1 ? "" : "s"})\n`);
  for (const error of errors) process.stdout.write(`- ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`PASS docs-check (${docSurfaces.length} surfaces, ${manifest.imports.length} routed imports, ${stageDirs.length} stages)\n`);
}
