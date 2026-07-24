#!/usr/bin/env node

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const settings = JSON.parse(fs.readFileSync(path.join(root, ".claude/settings.json"), "utf8"));
const instructions = fs.readFileSync(path.join(root, "CLAUDE.md"), "utf8");

assert.equal(settings.enabledPlugins?.["caveman@caveman"], true);
assert.equal(settings.enabledPlugins?.["ponytail@ponytail"], true);
assert.equal(settings.hooks?.SessionStart?.[0]?.hooks?.[0]?.command, ".claude/hooks/ff5-session-style-defaults.sh");
assert.match(instructions, /honor an explicit user mode change/);

const hook = path.join(root, ".claude/hooks/ff5-session-style-defaults.sh");
const result = spawnSync(hook, { cwd: root, encoding: "utf8", input: '{"hook_event_name":"SessionStart","source":"startup"}' });
assert.equal(result.status, 0, result.stderr);
const output = JSON.parse(result.stdout);
assert.equal(output.hookSpecificOutput?.hookEventName, "SessionStart");
assert.match(output.hookSpecificOutput?.additionalContext || "", /Caveman full/);
assert.match(output.hookSpecificOutput?.additionalContext || "", /Ponytail ultra/);

process.stdout.write("PASS test-ff5-session-style-defaults\n");
