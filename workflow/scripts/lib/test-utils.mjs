import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
// This helper lives in workflow/scripts/lib; test commands must run from the
// FF5 repository root, not from workflow/.
export const rootDir = path.resolve(scriptDir, "../../..");

export function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: options.cwd || rootDir,
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
  });
}

export function parseJson(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function assertPng(file) {
  const bytes = fs.readFileSync(file);
  assert.ok(bytes.length > 8);
  assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
}

export function makeTemp(prefix = "ff5-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}
