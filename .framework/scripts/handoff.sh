#!/usr/bin/env bash
# handoff.sh — Pillar 6. Writes a durable session-end artifact.
#
# Two outputs (always both):
#   1. <gsd>/SESSION.md or .framework/SESSION.md  — overwritten each call (current state)
#   2. <gsd>/handoffs/<date>-<session>.md         — appended (one new file per session)
#
# Usage:
#   handoff.sh \
#     --summary "what was done this session" \
#     [--cursor file:line] \
#     [--next "what's next"] \
#     [--blocker "blocker text" --blocker "..."] \
#     [--session-id <id>]
#
# Auto-collects: git branch, SHA, modified file count, last 3 commits, active slice.
set -euo pipefail

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"

SUMMARY=""
CURSOR=""
NEXT=""
BLOCKERS=()
SESSION_ID=""

REASON=""
while [ $# -gt 0 ]; do
  case "$1" in
    --summary)    SUMMARY="$2"; shift 2 ;;
    --cursor)     CURSOR="$2"; shift 2 ;;
    --next)       NEXT="$2"; shift 2 ;;
    --blocker)    BLOCKERS+=("$2"); shift 2 ;;
    --session-id) SESSION_ID="$2"; shift 2 ;;
    --reason)     REASON="$2"; shift 2 ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done

# Auto-handoff path (e.g. transcript-size monitor at red threshold) provides
# --reason but no --summary. Fill a stub so the artifact is still durable.
if [ -z "$SUMMARY" ] && [ -n "$REASON" ]; then
  SUMMARY="Automatic handoff triggered: $REASON. No human summary supplied — read the handoff body for git state, active slice, and recent commits."
fi

[ -z "$SUMMARY" ] && { echo "ERROR: --summary or --reason required" >&2; exit 1; }
[ -z "$SESSION_ID" ] && SESSION_ID="$(date -u +"%Y%m%dT%H%M%SZ")-$$"

PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$PWD}"
PROJECT_REAL=$(cd "$PROJECT_DIR" 2>/dev/null && pwd -P) || PROJECT_REAL="$PROJECT_DIR"

# Git state (graceful if not a git repo)
BRANCH=$(git -C "$PROJECT_REAL" branch --show-current 2>/dev/null || echo "")
SHA=$(git -C "$PROJECT_REAL" rev-parse --short HEAD 2>/dev/null || echo "")
DIRTY_COUNT=$( (git -C "$PROJECT_REAL" status --porcelain 2>/dev/null || true) | wc -l | tr -d ' ')
RECENT=$(git -C "$PROJECT_REAL" log --oneline -3 2>/dev/null || echo "")

# Active slice from STATE.md (look for first line under "## Active" or matching "Active milestone:")
STATE_FILE=""
if [ -f "$PROJECT_REAL/.gsd/STATE.md" ]; then
  STATE_FILE="$PROJECT_REAL/.gsd/STATE.md"
elif [ -f "$FRAMEWORK_DIR/../.gsd/STATE.md" ]; then
  STATE_FILE="$FRAMEWORK_DIR/../.gsd/STATE.md"
fi
ACTIVE_SLICE="<unknown>"
if [ -n "$STATE_FILE" ]; then
  ACTIVE_SLICE=$(awk '/^## Active milestone$/{f=1; next} f && NF{print; exit}' "$STATE_FILE" 2>/dev/null || echo "")
  [ -z "$ACTIVE_SLICE" ] && ACTIVE_SLICE="<unknown>"
fi

# Decide where SESSION.md + handoffs go
GSD_DIR=""
if [ -d "$PROJECT_REAL/.gsd" ] && [ -w "$PROJECT_REAL/.gsd" ]; then
  GSD_DIR="$PROJECT_REAL/.gsd"
elif [ -d "$FRAMEWORK_DIR/../.gsd" ] && [ -w "$FRAMEWORK_DIR/../.gsd" ]; then
  GSD_DIR="$FRAMEWORK_DIR/../.gsd"
fi

SESSION_FILE=""
if [ -d "$PROJECT_REAL/.framework" ] && [ -w "$PROJECT_REAL/.framework" ]; then
  SESSION_FILE="$PROJECT_REAL/.framework/SESSION.md"
elif [ -d "$FRAMEWORK_DIR" ] && [ -w "$FRAMEWORK_DIR" ]; then
  SESSION_FILE="$FRAMEWORK_DIR/SESSION.md"
fi

# Compose handoff body (used in both outputs)
TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
TMP_BODY=$(mktemp)
{
  echo "# HANDOFF"
  echo ""
  echo "- written: $TS"
  echo "- session: $SESSION_ID"
  echo "- repo:    $PROJECT_REAL"
  echo "- branch:  ${BRANCH:-<n/a>}"
  echo "- HEAD:    ${SHA:-<n/a>}"
  echo "- dirty:   $DIRTY_COUNT file(s) uncommitted"
  echo "- active:  $ACTIVE_SLICE"
  echo ""
  echo "## What was done"
  echo ""
  echo "$SUMMARY" | sed 's/^/  /'
  echo ""
  if [ -n "$NEXT" ]; then
    echo "## What's next"
    echo ""
    echo "$NEXT" | sed 's/^/  /'
    echo ""
  fi
  if [ -n "$CURSOR" ]; then
    echo "## Cursor"
    echo ""
    echo "  $CURSOR"
    echo ""
  fi
  if [ "${#BLOCKERS[@]}" -gt 0 ]; then
    echo "## Blockers"
    echo ""
    for b in "${BLOCKERS[@]}"; do echo "- $b"; done
    echo ""
  fi
  if [ -n "$RECENT" ]; then
    echo "## Recent commits"
    echo '```'
    echo "$RECENT"
    echo '```'
  fi
} > "$TMP_BODY"

# 1. Overwrite SESSION.md (current state)
if [ -n "$SESSION_FILE" ]; then
  cp "$TMP_BODY" "$SESSION_FILE"
  echo "wrote: $SESSION_FILE"
fi

# 2. Append durable handoff
if [ -n "$GSD_DIR" ]; then
  HOFF_DIR="$GSD_DIR/handoffs"
  mkdir -p "$HOFF_DIR"
  HOFF_FILE="$HOFF_DIR/${SESSION_ID}.md"
  cp "$TMP_BODY" "$HOFF_FILE"
  echo "wrote: $HOFF_FILE"
fi

rm -f "$TMP_BODY"
