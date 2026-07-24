#!/usr/bin/env bash
# transcript-size-monitor.sh — PostToolUse hook. Soft-nudge as context grows.
#
# This is the "Ralph-loop replacement" — but smarter. We watch transcript file
# size as a proxy for context saturation, then nudge or force a clean handoff
# before context degradation kicks in.
#
# At 1M-token context window, useful thresholds (empirical):
#   < 5 MB   silent (well within 1M)
#   5-8 MB   nudge: commit + update STATE.md
#   8-15 MB  hard nudge: commit + /handoff + new session
#   > 15 MB  force: emit a structured warning the user can't easily miss
#
# Source: gsd-2 fresh-context-per-task + TÂCHES auto-handoff at 10% tokens +
# the OLD Workspace "Ralph Loop Protocol" 3/5/8 MB table (scaled up).
#
# Reads JSON payload on stdin: { tool_name, tool_input, transcript_path, ... }
# Returns advisory output via systemMessage / additionalContext.
# NEVER blocks — this is informational. Exit 0 always.

set -euo pipefail

# Thresholds — scaled to 1M context window
NUDGE_BYTES=$((5 * 1024 * 1024))    # 5 MB
HARD_BYTES=$((8 * 1024 * 1024))     # 8 MB
FORCE_BYTES=$((15 * 1024 * 1024))   # 15 MB

PAYLOAD=$(cat 2>/dev/null || echo '{}')
if ! command -v jq >/dev/null 2>&1; then
  exit 0
fi

# Role coordination (heartbeat + inbox nudge) removed — AgentOS runs
# single-session. FRAMEWORK_DIR is still used by the drift check below.
FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"

# Drift check: compare current tool_name against session anchor goal.
# Fires at most once every 5 minutes. If the tool being called doesn't connect
# to the goal, emit a gentle nudge. Not blocking — advisory only.
DRIFT_INTERVAL=300
DRIFT_STATE_DIR="${HOME}/.claude/state"
mkdir -p "$DRIFT_STATE_DIR" 2>/dev/null || true
DRIFT_FILE="$DRIFT_STATE_DIR/drift-check-last"
NOW_DRIFT=$(date -u +%s)
LAST_DRIFT=0
[ -f "$DRIFT_FILE" ] && LAST_DRIFT=$(cat "$DRIFT_FILE" 2>/dev/null || echo 0)
if [ $((NOW_DRIFT - LAST_DRIFT)) -ge "$DRIFT_INTERVAL" ]; then
  echo "$NOW_DRIFT" > "$DRIFT_FILE" 2>/dev/null || true
  # Find anchor
  ANCHOR_GSD=""
  PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$PWD}"
  PROJECT_REAL=$(cd "$PROJECT_DIR" 2>/dev/null && pwd -P) || PROJECT_REAL="$PROJECT_DIR"
  if [ -d "$PROJECT_REAL/.gsd" ]; then
    ANCHOR_GSD="$PROJECT_REAL/.gsd"
  elif [ -d "$FRAMEWORK_DIR/../.gsd" ]; then
    ANCHOR_GSD="$FRAMEWORK_DIR/../.gsd"
  fi
  ANCHOR_PATH="$ANCHOR_GSD/runtime/session-anchor.md"
  if [ -n "$ANCHOR_GSD" ] && [ -f "$ANCHOR_PATH" ]; then
    GOAL_LINE=$(awk '/^## Goal/{found=1; next} found && /^[^#]/ && NF{print; exit}' "$ANCHOR_PATH" 2>/dev/null || echo "")
    if [ -n "$GOAL_LINE" ] && [ "$GOAL_LINE" != "null" ]; then
      TOOL_NAME=$(echo "$PAYLOAD" | jq -r '.tool_name // ""' 2>/dev/null || echo "")
      TOOL_INPUT=$(echo "$PAYLOAD" | jq -r '.tool_input // {} | tostring' 2>/dev/null | head -c 200 || echo "")
      # Emit drift context so the model can self-check. The model sees this as
      # additionalContext and decides if a nudge is needed — we don't try to
      # parse semantic relevance in bash.
      DRIFT_MSG="⚓ Drift check — Goal: ${GOAL_LINE} | Current tool: ${TOOL_NAME}"
      jq -n --arg msg "$DRIFT_MSG" '{
        hookSpecificOutput: {
          hookEventName: "PostToolUse",
          additionalContext: $msg
        }
      }'
      exit 0
    fi
  fi
fi

TRANSCRIPT_PATH=$(echo "$PAYLOAD" | jq -r '.transcript_path // ""')
# If transcript_path isn't supplied, give up silently — we have no signal
[ -z "$TRANSCRIPT_PATH" ] || [ "$TRANSCRIPT_PATH" = "null" ] && exit 0
[ ! -f "$TRANSCRIPT_PATH" ] && exit 0

SIZE_BYTES=$(wc -c < "$TRANSCRIPT_PATH" 2>/dev/null | tr -d ' ')
[ -z "$SIZE_BYTES" ] && exit 0

# State file — avoid nudging on every single tool call once at a threshold
STATE_DIR="${HOME}/.claude/state"
mkdir -p "$STATE_DIR" 2>/dev/null || true
SESSION_HASH=$(echo "$TRANSCRIPT_PATH" | shasum | awk '{print $1}' | cut -c1-12)
NUDGE_STATE="$STATE_DIR/transcript-nudge-$SESSION_HASH"

last_level() {
  [ -f "$NUDGE_STATE" ] && cat "$NUDGE_STATE" 2>/dev/null || echo "0"
}

set_level() {
  echo "$1" > "$NUDGE_STATE" 2>/dev/null || true
}

CURRENT_LEVEL=$(last_level)
NEW_LEVEL=0

if [ "$SIZE_BYTES" -ge "$FORCE_BYTES" ]; then
  NEW_LEVEL=3
elif [ "$SIZE_BYTES" -ge "$HARD_BYTES" ]; then
  NEW_LEVEL=2
elif [ "$SIZE_BYTES" -ge "$NUDGE_BYTES" ]; then
  NEW_LEVEL=1
fi

# Only emit if level INCREASED — otherwise stay silent
[ "$NEW_LEVEL" -le "$CURRENT_LEVEL" ] && exit 0

SIZE_MB=$(awk "BEGIN { printf \"%.1f\", $SIZE_BYTES / 1024 / 1024 }")
# Note: deliberately not reporting %-of-context — transcripts include tool-call
# JSON, message metadata, and other overhead that makes byte-to-token ratios
# unreliable. MB is the measurable thing; the threshold is calibrated for 1M
# context behavior, not a fixed conversion.

case "$NEW_LEVEL" in
  1)
    MESSAGE="⚠ Transcript at ${SIZE_MB} MB (threshold: 5 MB). Soft nudge: finish the current step, commit, update STATE.md active_slice/intent. Continue if you have headroom for the next slice."
    ;;
  2)
    MESSAGE="🟠 Transcript at ${SIZE_MB} MB (threshold: 8 MB). HARD NUDGE: commit current work, update STATE.md session-context (intent/gotcha/next), invoke /handoff, and start a fresh session. Context degradation kicks in past ~80% of window."
    ;;
  3)
    MESSAGE="🔴 Transcript at ${SIZE_MB} MB (threshold: 15 MB). STOP and /handoff NOW. Continuing past this point risks losing precision on plans, code, and decisions made earlier in this session. Commit any clean work, run /handoff, exit."
    # Auto-trigger handoff at red threshold. Fire-and-forget — never block the
    # tool call. Sets a marker so downstream session-start hooks know a
    # context-saturation handoff was written rather than a clean one.
    HANDOFF_SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/scripts/handoff.sh"
    if [ -x "$HANDOFF_SCRIPT" ]; then
      AUTO_HANDOFF_MARKER="$STATE_DIR/auto-handoff-$SESSION_HASH"
      if [ ! -f "$AUTO_HANDOFF_MARKER" ]; then
        # Run handoff in background; capture path for the message. 5s timeout
        # so a slow handoff never delays a real tool call.
        HANDOFF_OUT=$(timeout 5 "$HANDOFF_SCRIPT" --reason "auto-red-threshold-${SIZE_MB}MB" 2>&1 || echo "[handoff-skipped]")
        echo "$HANDOFF_OUT" > "$AUTO_HANDOFF_MARKER" 2>/dev/null || true
        MESSAGE="${MESSAGE}

AUTO-HANDOFF written. Output: $(echo "$HANDOFF_OUT" | tail -1)"
      fi
    fi
    ;;
esac

set_level "$NEW_LEVEL"

# Use additionalContext to surface the message in the transcript without
# blocking the tool call. This appears as an assistant-visible system note.
jq -n --arg msg "$MESSAGE" '{
  hookSpecificOutput: {
    hookEventName: "PostToolUse",
    additionalContext: $msg
  }
}'
exit 0
