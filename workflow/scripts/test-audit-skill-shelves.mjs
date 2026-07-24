#!/usr/bin/env node

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(scriptDir, "../..");
const sourceAudit = path.join(rootDir, "workflow/scripts/audit-skill-shelves.mjs");
const skill = [
  "---",
  "name: demo",
  "description: Use when a demo skill needs structural validation.",
  "status: working",
  "---",
  "",
  "# demo",
  "",
  "## When to use",
  "",
  "- For a demo.",
  "",
  "## When NOT to use",
  "",
  "- Never.",
  "",
  "## Recipe",
  "",
  "1. Run it.",
  "",
].join("\n");

function audit(root) {
  return spawnSync(process.execPath, [path.join(root, "workflow/scripts/audit-skill-shelves.mjs"), "--json"], {
    cwd: root,
    encoding: "utf8",
  });
}

{
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "ff5-skill-audit-"));
  const canonical = path.join(temp, "workflow/1_ORCHESTRATE/demo.md");
  const deployed = path.join(temp, ".claude/skills/demo/SKILL.md");
  fs.mkdirSync(path.dirname(canonical), { recursive: true });
  fs.mkdirSync(path.dirname(deployed), { recursive: true });
  fs.mkdirSync(path.join(temp, "workflow/scripts"), { recursive: true });
  fs.copyFileSync(sourceAudit, path.join(temp, "workflow/scripts/audit-skill-shelves.mjs"));
  fs.writeFileSync(path.join(temp, "workflow/skill-import-manifest.json"), JSON.stringify({
    schema_version: "1.0.0",
    imports: [{ id: "demo", path: "workflow/1_ORCHESTRATE/demo.md" }],
    deferred: [],
  }));
  fs.writeFileSync(canonical, skill);
  fs.writeFileSync(deployed, skill);

  try {
    const copy = audit(temp);
    assert.notEqual(copy.status, 0, "A regular-file deployed copy must fail the shelf audit (drift-proof rule).");
    assert.match(copy.stdout, /regular-file copy/);
    fs.rmSync(deployed);
    fs.symlinkSync(path.join(temp, "workflow/other.md"), deployed);
    fs.writeFileSync(path.join(temp, "workflow/other.md"), skill);
    const wrongTarget = audit(temp);
    assert.notEqual(wrongTarget.status, 0, "A symlink to the wrong file must fail the shelf audit.");
    assert.match(wrongTarget.stdout, /not the canonical source/);
    fs.rmSync(deployed);
    fs.symlinkSync("../../../workflow/1_ORCHESTRATE/demo.md", deployed);
    const match = audit(temp);
    assert.equal(match.status, 0, match.stderr || match.stdout);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

process.stdout.write("PASS test-audit-skill-shelves\n");
