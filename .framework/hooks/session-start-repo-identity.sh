#!/usr/bin/env bash
# Pillar 1: SessionStart hook. Asserts repo identity, echoes identity card into the
# session, writes .framework/SESSION.md, appends to .gsd/runtime/sessions.jsonl.
#
# Reads JSON payload on stdin: { session_id, hook_event_name, source, model }
# Reads $CLAUDE_PROJECT_DIR (set by Claude Code).
# Reads $AGENTOS_FRAMEWORK_DIR (override, defaults to /Users/you/AgentOS/.framework).
# stdout is injected into the session context.
set -euo pipefail

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"
MANIFEST="$FRAMEWORK_DIR/repos.json"

PAYLOAD=$(cat 2>/dev/null || echo '{}')
SOURCE="unknown"
SESSION_ID=""
if command -v jq >/dev/null 2>&1; then
  SOURCE=$(echo "$PAYLOAD" | jq -r '.source // "unknown"' 2>/dev/null || echo "unknown")
  SESSION_ID=$(echo "$PAYLOAD" | jq -r '.session_id // empty' 2>/dev/null || echo "")
fi

PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$PWD}"
PROJECT_REAL=$(cd "$PROJECT_DIR" 2>/dev/null && pwd -P) || PROJECT_REAL="$PROJECT_DIR"

ORIGIN=$(git -C "$PROJECT_REAL" remote get-url origin 2>/dev/null || echo "")
BRANCH=$(git -C "$PROJECT_REAL" branch --show-current 2>/dev/null || echo "")
SHA=$(git -C "$PROJECT_REAL" rev-parse --short HEAD 2>/dev/null || echo "")

REPO_NAME=""
REPO_ROLE=""
IDENTITY="unknown"

if [ -f "$MANIFEST" ] && command -v jq >/dev/null 2>&1; then
  # ASCII Unit Separator (0x1F) avoids the bash read-collapses-adjacent-whitespace
  # rule that affects IFS=$'\t' when expected_origin is null.
  while IFS=$'\x1f' read -r NAME ROLE EXP_ORIGIN LEGACY_PATHS; do
    [ -z "$NAME" ] && continue
    if [ -n "$LEGACY_PATHS" ]; then
      for LP in $LEGACY_PATHS; do
        LP_REAL=$(cd "$LP" 2>/dev/null && pwd -P) || LP_REAL="$LP"
        if [ "$PROJECT_REAL" = "$LP_REAL" ]; then
          REPO_NAME="$NAME"; REPO_ROLE="$ROLE"; IDENTITY="matched-by-path"
          break 2
        fi
      done
    fi
    if [ -n "$ORIGIN" ] && [ -n "$EXP_ORIGIN" ] && [ "$ORIGIN" = "$EXP_ORIGIN" ]; then
      REPO_NAME="$NAME"; REPO_ROLE="$ROLE"; IDENTITY="matched-by-origin"
      break
    fi
  done < <(jq -r '.repos | to_entries[] | [.key, .value.role, (.value.expected_origin // ""), (.value.legacy_paths // [] | join(" "))] | join("")' "$MANIFEST" 2>/dev/null || true)
fi

if [ "$IDENTITY" = "unknown" ]; then
  cat <<EOF
[AgentOS / Pillar 1] Repo identity UNKNOWN.
  PROJECT_DIR: $PROJECT_REAL
  origin:      ${ORIGIN:-<not a git repo>}
  branch:      ${BRANCH:-<n/a>}
  HEAD:        ${SHA:-<n/a>}
  source:      $SOURCE
Add this repo to $MANIFEST under .repos to enable cross-repo guard + promotion.
EOF
else
  cat <<EOF
[AgentOS / Pillar 1] Repo identity: $REPO_NAME ($REPO_ROLE) — $IDENTITY
  PROJECT_DIR: $PROJECT_REAL
  origin:      $ORIGIN
  branch:      $BRANCH
  HEAD:        $SHA
  source:      $SOURCE
EOF
fi

# Session Anchor: print the anchor if it exists so every session (including
# post-compaction) starts with the immutable goal and current path.
ANCHOR_FILE=""
GSD_ROOT=""
if [ -d "$PROJECT_REAL/.gsd" ]; then
  GSD_ROOT="$PROJECT_REAL/.gsd"
elif [ -d "$FRAMEWORK_DIR/../.gsd" ]; then
  GSD_ROOT="$FRAMEWORK_DIR/../.gsd"
fi
if [ -n "$GSD_ROOT" ] && [ -f "$GSD_ROOT/runtime/session-anchor.md" ]; then
  echo ""
  echo "--- SESSION ANCHOR ---"
  cat "$GSD_ROOT/runtime/session-anchor.md"
  echo "--- END ANCHOR ---"
  echo ""
fi

# Write SESSION.md (prefer in-repo .framework/SESSION.md, fallback to workspace)
SESSION_FILE=""
if [ -d "$PROJECT_REAL/.framework" ] && [ -w "$PROJECT_REAL/.framework" ]; then
  SESSION_FILE="$PROJECT_REAL/.framework/SESSION.md"
elif [ -d "$FRAMEWORK_DIR" ] && [ -w "$FRAMEWORK_DIR" ]; then
  SESSION_FILE="$FRAMEWORK_DIR/SESSION.md"
fi
if [ -n "$SESSION_FILE" ]; then
  {
    echo "# SESSION"
    echo ""
    echo "Last updated: $(date -u +"%Y-%m-%dT%H:%M:%SZ")"
    echo "Source:       $SOURCE"
    echo ""
    echo "## Repo identity"
    echo "- name:   ${REPO_NAME:-<unknown>}"
    echo "- role:   ${REPO_ROLE:-<unknown>}"
    echo "- match:  $IDENTITY"
    echo "- dir:    $PROJECT_REAL"
    echo "- origin: ${ORIGIN:-<not a git repo>}"
    echo "- branch: ${BRANCH:-<n/a>}"
    echo "- HEAD:   ${SHA:-<n/a>}"
  } > "$SESSION_FILE"
fi

# Append to sessions.jsonl
GSD_RUNTIME=""
if [ -d "$PROJECT_REAL/.gsd" ] && [ -w "$PROJECT_REAL/.gsd" ]; then
  GSD_RUNTIME="$PROJECT_REAL/.gsd/runtime"
elif [ -d "$FRAMEWORK_DIR/../.gsd" ] && [ -w "$FRAMEWORK_DIR/../.gsd" ]; then
  GSD_RUNTIME="$FRAMEWORK_DIR/../.gsd/runtime"
fi
if [ -n "$GSD_RUNTIME" ]; then
  mkdir -p "$GSD_RUNTIME"
  printf '{"ts":"%s","event":"session-start","source":"%s","repo":"%s","role":"%s","identity":"%s","branch":"%s","sha":"%s","dir":"%s"}\n' \
    "$(date -u +"%Y-%m-%dT%H:%M:%SZ")" \
    "$SOURCE" "${REPO_NAME:-unknown}" "${REPO_ROLE:-unknown}" "$IDENTITY" "${BRANCH:-}" "${SHA:-}" "$PROJECT_REAL" \
    >> "$GSD_RUNTIME/sessions.jsonl"
fi

exit 0
