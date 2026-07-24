# Framework hooks

Hooks wired in `.claude/settings.json` (subdirs symlink into `.framework/`). All read a JSON
payload on stdin and follow the Claude Code hook contract: exit 0 = allow, exit 2 + a
`hookSpecificOutput.permissionDecision:"deny"` JSON on stdout = block. The PreToolUse guards are
**bash + jq**, **fail-open without jq** (and on malformed JSON), and macOS/BSD-grep safe (no `\b`).
(Some SessionStart hooks also shell out to `python3` as a JSON-parse fallback.)

| Hook | Event · matcher | What it does |
|---|---|---|
| `session-start-repo-identity.sh` | SessionStart | Pillar 1 — verify which repo this is, print identity. |
| `session-start-print-state.sh` | SessionStart | Print STATE digest + latest handoff. |
| `pre-tool-use-cross-repo-guard.sh` | PreToolUse · Edit\|Write\|NotebookEdit | Block writes outside the active repo / shared paths. |
| `pre-tool-use-plan-required.sh` | PreToolUse · Edit\|Write\|NotebookEdit | Require an in-progress slice plan before editing source code. |
| **`pre-tool-use-bash-guard.sh`** | **PreToolUse · Bash + mutating `mcp__runpod__*`** | **Block destructive shell commands + protected-endpoint mutations.** |
| `transcript-size-monitor.sh` | PostToolUse | Warn when the transcript grows large. |
| `stop-render-gsd-state.sh` | Stop | Render GSD state. |
| `stop-write-handoff.sh` | Stop | Write a session handoff. |

## pre-tool-use-bash-guard.sh (HB1)

Two enforcement layers:

1. **RunPod tool layer** — for `mcp__runpod__delete-*/update-*/stop-*` tool calls, DENY if any
   **protected id** appears anywhere in `tool_input`. Protected ids live in
   `repos.json → .protected_runpod_ids.ids` (fallback: hardcoded `ENDPOINT_B`). Enforces the
   "never touch prod" rule at the strongest layer — the tool itself, not just the shell.

2. **Bash layer** — scans the command, quote-aware:
   - inert quoted literals (e.g. a commit message) are **stripped** before scanning → no false trips;
   - command-substitution (`$(...)`, backticks) — which *executes* — **is** scanned;
   - `eval` / `sh -c` / `xargs` wrappers also re-scan the raw command.

   Detection is split: **`rm -rf` target logic** and the **protected-id-in-shell** check live in the
   script (they need conditional logic); everything else is a flat regex in **`danger-patterns.txt`**.

### Adding / changing a danger rule

Edit `danger-patterns.txt` — **no code change needed**. One rule per line, TAB-separated:

```
SEVERITY <TAB> ERE_REGEX <TAB> REASON
```

- `SEVERITY` = `BLOCK` (deny + exit 2) or `WARN` (stderr note, allow).
- `ERE_REGEX` = extended regex, **case-sensitive** (so `-D` ≠ `-d`), no `\b`
  (use `(^|[[:space:]])` … `([[:space:]]|$)`).
- `REASON` = shown to the agent on match — state the danger **and** the safe alternative.

To protect another RunPod id: add it to `repos.json → .protected_runpod_ids.ids`.

### Test

```
bash .framework/scripts/test-bash-guard.sh   # 24 fixtures; exit 0 = all pass
```

Covers: protected-endpoint deletes (tool + shell), force-push, reset --hard, clean -f,
whole-tree discard, mass-stage, recursive-rm path logic, prisma reset, docker image rm, and the
quote-awareness cases (danger string inside a literal = allow; inside `$(...)` = block).

### Design notes
- **Fail-open on uncertainty, fail-closed on explicit danger.** A guard that blocks too much gets
  disabled. We block on exact matches, warn on the gray zone, and pass everything else.
- **No node dependency.** ECC's `shell-substitution.js` (494 LOC) was studied but not lifted — a
  node subprocess per Bash call on a 5s-timeout bash hook isn't worth it for pattern matching. The
  needed subset (substitution extraction + literal stripping) is reimplemented in bash.
