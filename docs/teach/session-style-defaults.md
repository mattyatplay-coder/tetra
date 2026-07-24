---
title: FF5 project session style defaults
type: teach
teach_type: recipe
status: verified
created: 2026-07-14
repo: /Users/you/Claude_Fable_5/FuguFable5
slice_or_task: S62-session-style-defaults
task_type: housekeeping
audience_model: coding-agent
source_commit: uncommitted workspace change
sources:
  - .claude/settings.json
  - .claude/hooks/ff5-session-style-defaults.sh
  - CLAUDE.md
validation:
  - settings JSON assertion
  - SessionStart hook JSON assertion
  - claude --init-only
rollback: Remove the SessionStart entry, Caveman declaration, default-modes section, and hook file.
---

## What Was Built

Project-level Caveman and Ponytail declarations plus a SessionStart hook that sets Caveman `full` and Ponytail `ultra` before every FF5 Claude Code session prompt.

## When To Use This Recipe

Use when an installed Claude Code plugin must become an FF5 project default.

## When Not To Use This Recipe

Do not use to override an explicit user mode change or to duplicate a plugin's full skill text.

## Prerequisites

Claude Code is installed and the named plugin is installed on the host.

## Exact Build Steps

1. Add the plugin IDs under `enabledPlugins` in `.claude/settings.json`.
2. Register a `.claude/hooks/` command under `hooks.SessionStart`.
3. Emit `hookSpecificOutput.hookEventName` as `SessionStart` with default context.
4. Add a short static fallback in `CLAUDE.md`.
5. Run the validation commands below.

## Inputs And Parameters

`caveman@caveman` and `ponytail@ponytail` are plugin IDs. Caveman defaults to `full`; Ponytail defaults to `ultra` for this project.

## Files And Entry Points

`.claude/settings.json` registers both plugins and the hook. `.claude/hooks/ff5-session-style-defaults.sh` emits startup context. `CLAUDE.md` documents the policy.

## Routing And Runtime Flow

Claude Code reads project settings, fires SessionStart for startup, resume, clear, and compaction, then inserts hook context before the next prompt.

## Validation Commands

```bash
node -e 'const s=require("./.claude/settings.json"); if (!s.enabledPlugins["caveman@caveman"] || !s.enabledPlugins["ponytail@ponytail"] || !s.hooks.SessionStart) process.exit(1)'
printf '%s' '{"hook_event_name":"SessionStart","source":"startup"}' | .claude/hooks/ff5-session-style-defaults.sh
claude --init-only
```

## Review Checklist

Check plugin IDs, hook JSON-only stdout, explicit user override wording, and no changed unrelated settings.

## Common Failure Modes

Missing plugin: install it once with Claude Code, then retry startup. Invalid hook JSON: run the hook directly and parse stdout. User wants another mode: honor their explicit request.

## Rollback

Remove the SessionStart entry, Caveman declaration, default-modes section, and hook file.

## How To Turn This Into A Skill

Use a `session-style-defaults` skill only if multiple projects need an identical policy; otherwise keep this three-file project configuration.

## Small-Model Task Packet

```json
{
  "schema_version": "1.0.0",
  "lane_id": "tiny-mechanical",
  "target_repo": "/Users/you/Claude_Fable_5/FuguFable5",
  "evidence_dir": ".ff5-evidence/S62-session-style-defaults",
  "task": {
    "summary": "Set FF5 project session defaults.",
    "user_request": "Enable Caveman and Ponytail project-wide with startup defaults.",
    "non_goals": ["Do not change plugin source", "Do not change user settings"]
  },
  "preconditions": ["Plugins are installed", "User approved the session mode policy"],
  "discovery_evidence": [".claude/settings.json", "docs/teach/session-style-defaults.md"],
  "allowed_files": [
    {"path": ".claude/settings.json", "state": "existing", "reason": "project plugin and hook configuration"},
    {"path": ".claude/hooks/ff5-session-style-defaults.sh", "state": "existing", "reason": "SessionStart context"},
    {"path": "CLAUDE.md", "state": "existing", "reason": "static policy"}
  ],
  "forbidden_files": [".claude/settings.local.json", ".env", "node_modules"],
  "validation_commands": [
    {"command": "claude --init-only", "cwd": "/Users/you/Claude_Fable_5/FuguFable5", "required": true, "notes": "SessionStart exits cleanly"}
  ],
  "required_artifacts": ["warning-ledger"],
  "success_criteria": ["Both plugins are project-declared", "SessionStart emits both defaults"],
  "repair_policy": {"max_repair_loops": 0, "stop_on_invented_path": true, "stop_on_forbidden_file_touch": true},
  "capability_tier": "tiny-mechanical",
  "required_model_tier": "small"
}
```
