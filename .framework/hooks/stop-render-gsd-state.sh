#!/usr/bin/env bash
# Pillar 3: Stop hook. Captures end-of-session state into .gsd/runtime/.
# Writes two artifacts (idempotent for `last-session.json`):
#   - .gsd/runtime/sessions.jsonl  (appended: one event per stop)
#   - .gsd/runtime/last-session.json (overwritten: most-recent snapshot)
#
# Does NOT auto-edit STATE.md — STATE.md is hand-curated, hook only writes
# to dedicated runtime files.
#
# Reads JSON payload on stdin: { session_id, transcript_path, stop_hook_active, ... }
# Reads $CLAUDE_PROJECT_DIR.
set -euo pipefail

# Stop-hook contract: emit a no-op JSON verdict on EVERY exit path. Codex parses a
# Stop hook's stdout as JSON and warns "invalid stop hook JSON output" on empty
# output; Claude Code treats {"continue": true} as the default no-op (it is not
# surfaced to the user). The EXIT trap also covers the early "no writable .gsd"
# exit and any set -e error exit, so a logging hiccup never wedges session close.
# printf (not jq) so it still fires when jq is absent.
emit_stop_verdict() { printf '%s\n' '{"continue": true}'; }
trap emit_stop_verdict EXIT

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"
PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$PWD}"
PROJECT_REAL=$(cd "$PROJECT_DIR" 2>/dev/null && pwd -P) || PROJECT_REAL="$PROJECT_DIR"

PAYLOAD=$(cat 2>/dev/null || echo '{}')
SESSION_ID="unknown"
STOP_REASON=""
if command -v jq >/dev/null 2>&1; then
  SESSION_ID=$(echo "$PAYLOAD" | jq -r '.session_id // "unknown"' 2>/dev/null || echo "unknown")
  STOP_REASON=$(echo "$PAYLOAD" | jq -r '.stop_hook_active // empty' 2>/dev/null || echo "")
fi

# Find .gsd dir (per-repo first, workspace second).
GSD_DIR=""
if [ -d "$PROJECT_REAL/.gsd" ] && [ -w "$PROJECT_REAL/.gsd" ]; then
  GSD_DIR="$PROJECT_REAL/.gsd"
elif [ -d "$FRAMEWORK_DIR/../.gsd" ] && [ -w "$FRAMEWORK_DIR/../.gsd" ]; then
  GSD_DIR="$FRAMEWORK_DIR/../.gsd"
fi
[ -z "$GSD_DIR" ] && exit 0  # nothing to do without a writable .gsd

RUNTIME="$GSD_DIR/runtime"
mkdir -p "$RUNTIME"

# Git state (graceful if not a git repo).
BRANCH=$(git -C "$PROJECT_REAL" branch --show-current 2>/dev/null || echo "")
SHA=$(git -C "$PROJECT_REAL" rev-parse --short HEAD 2>/dev/null || echo "")
DIRTY_COUNT=$( (git -C "$PROJECT_REAL" status --porcelain 2>/dev/null || true) | wc -l | tr -d ' ')
LAST_COMMIT=$(git -C "$PROJECT_REAL" log -1 --pretty='%h %s' 2>/dev/null || echo "")

# Cross-reference the matching session-start, if any (last entry in sessions.jsonl
# with the same session_id). Compute approximate duration in seconds.
DURATION_SEC=""
START_TS=""
if [ -f "$RUNTIME/sessions.jsonl" ] && command -v jq >/dev/null 2>&1 && [ "$SESSION_ID" != "unknown" ]; then
  START_TS=$(grep -F "\"session_id\":\"$SESSION_ID\"" "$RUNTIME/sessions.jsonl" 2>/dev/null \
    | jq -r 'select(.event=="session-start") | .ts' 2>/dev/null \
    | tail -1 || echo "")
  if [ -n "$START_TS" ] && command -v python3 >/dev/null 2>&1; then
    DURATION_SEC=$(python3 -c "
import sys, datetime
try:
    s=datetime.datetime.fromisoformat('$START_TS'.replace('Z','+00:00'))
    n=datetime.datetime.now(datetime.timezone.utc)
    print(int((n-s).total_seconds()))
except Exception:
    pass" 2>/dev/null || echo "")
  fi
fi

TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")

# 1. Append to sessions.jsonl
{
  printf '{"ts":"%s","event":"session-stop","session_id":"%s","repo_dir":"%s","branch":"%s","sha":"%s","dirty":%s,"duration_sec":%s,"stop_hook_active":"%s"}\n' \
    "$TS" \
    "$SESSION_ID" \
    "$PROJECT_REAL" \
    "${BRANCH:-}" \
    "${SHA:-}" \
    "${DIRTY_COUNT:-0}" \
    "${DURATION_SEC:-null}" \
    "${STOP_REASON:-}"
} >> "$RUNTIME/sessions.jsonl"

# 2. Overwrite last-session.json snapshot (includes anchor goal + path)
ANCHOR_GOAL=""
ANCHOR_PATH_ITEMS=""
ANCHOR_FILE="$GSD_DIR/runtime/session-anchor.md"
if [ -f "$ANCHOR_FILE" ]; then
  ANCHOR_GOAL=$(awk '/^## Goal/{found=1; next} found && /^[^#]/ && NF{print; exit}' "$ANCHOR_FILE" 2>/dev/null || echo "")
  ANCHOR_PATH_ITEMS=$(awk '/^## Current Path/{found=1; next} /^##/{if(found) exit} found && /^- /{print}' "$ANCHOR_FILE" 2>/dev/null | head -10 || echo "")
fi
if command -v jq >/dev/null 2>&1; then
  jq -n \
    --arg ts "$TS" \
    --arg session_id "$SESSION_ID" \
    --arg repo_dir "$PROJECT_REAL" \
    --arg branch "$BRANCH" \
    --arg sha "$SHA" \
    --argjson dirty "${DIRTY_COUNT:-0}" \
    --arg last_commit "$LAST_COMMIT" \
    --arg start_ts "$START_TS" \
    --arg duration "$DURATION_SEC" \
    --arg anchor_goal "$ANCHOR_GOAL" \
    --arg anchor_path "$ANCHOR_PATH_ITEMS" \
    '{ts:$ts, session_id:$session_id, repo_dir:$repo_dir, branch:$branch, sha:$sha, dirty:$dirty, last_commit:$last_commit, started_at:$start_ts, duration_sec:($duration | if . == "" then null else tonumber end), anchor_goal:$anchor_goal, anchor_path:$anchor_path}' \
    > "$RUNTIME/last-session.json"
fi

# Durable artifacts are the two files above; the only stdout is the no-op JSON
# verdict emitted by the EXIT trap at the top of this file.
exit 0
