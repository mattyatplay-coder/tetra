#!/usr/bin/env bash
# Pillar 1: PreToolUse hook. Blocks Edit/Write/NotebookEdit/apply_patch whose
# target path is outside the active repo (or its allowed shared paths from
# repos.json). Supports both Claude Code (file_path in tool_input) and Codex
# (file paths embedded in apply_patch command text).
#
# Reads JSON payload on stdin: { tool_name, tool_input, tool_use_id }
# Returns JSON on stdout + exit 2 to deny; exit 0 to allow.
set -euo pipefail

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"
MANIFEST="$FRAMEWORK_DIR/repos.json"

PAYLOAD=$(cat 2>/dev/null || echo '{}')
if ! command -v jq >/dev/null 2>&1; then
  exit 0
fi

TOOL_NAME=$(echo "$PAYLOAD" | jq -r '.tool_name // ""')
case "$TOOL_NAME" in
  Edit|Write|NotebookEdit|apply_patch) ;;
  *) exit 0 ;;
esac

PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$PWD}"
PROJECT_REAL=$(cd "$PROJECT_DIR" 2>/dev/null && pwd -P) || PROJECT_REAL="$PROJECT_DIR"

# --- Collect file paths to check ---
FILE_PATHS=()

if [ "$TOOL_NAME" = "apply_patch" ]; then
  PATCH_TEXT=$(echo "$PAYLOAD" | jq -r '.tool_input.command // ""')
  if [ -n "$PATCH_TEXT" ]; then
    while IFS= read -r line; do
      case "$line" in
        "*** Add File: "*|"*** Update File: "*|"*** Delete File: "*)
          REL_PATH="${line#*File: }"
          REL_PATH=$(echo "$REL_PATH" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
          [ -n "$REL_PATH" ] && FILE_PATHS+=("$PROJECT_REAL/$REL_PATH")
          ;;
        "*** Move to: "*)
          REL_PATH="${line#*Move to: }"
          REL_PATH=$(echo "$REL_PATH" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
          [ -n "$REL_PATH" ] && FILE_PATHS+=("$PROJECT_REAL/$REL_PATH")
          ;;
      esac
    done <<< "$PATCH_TEXT"
  fi
else
  FP=$(echo "$PAYLOAD" | jq -r '.tool_input.file_path // ""')
  [ -n "$FP" ] && FILE_PATHS+=("$FP")
fi

[ "${#FILE_PATHS[@]}" -eq 0 ] && exit 0

# --- Build allowed-path list ---
ALLOWED_PATHS=("$PROJECT_REAL")
if [ -f "$MANIFEST" ]; then
  while IFS= read -r SHARED; do
    [ -z "$SHARED" ] && continue
    SHARED_REAL=$(cd "$SHARED" 2>/dev/null && pwd -P) || SHARED_REAL="$SHARED"
    ALLOWED_PATHS+=("$SHARED_REAL")
  done < <(jq -r '.shared_writable[]?' "$MANIFEST" 2>/dev/null || true)
fi

# --- Check each path ---
check_path() {
  local TARGET_ABS="$1"

  # Canonicalize: resolve symlinks and collapse .. segments.
  # Try realpath (works even on nonexistent paths with -m on Linux, but macOS
  # realpath needs the file to exist). Fall back to python3 which is always
  # present on macOS. Last resort: cd to parent dir.
  local RESOLVED=""
  if command -v realpath >/dev/null 2>&1; then
    RESOLVED=$(realpath -m "$TARGET_ABS" 2>/dev/null || true)
  fi
  if [ -z "$RESOLVED" ] && command -v python3 >/dev/null 2>&1; then
    RESOLVED=$(python3 -c "import os,sys; print(os.path.normpath(sys.argv[1]))" "$TARGET_ABS" 2>/dev/null || true)
  fi
  if [ -z "$RESOLVED" ]; then
    local TARGET_DIR TARGET_BASE TARGET_DIR_REAL
    TARGET_DIR=$(dirname "$TARGET_ABS")
    TARGET_BASE=$(basename "$TARGET_ABS")
    TARGET_DIR_REAL=$(cd "$TARGET_DIR" 2>/dev/null && pwd -P) || TARGET_DIR_REAL="$TARGET_DIR"
    RESOLVED="$TARGET_DIR_REAL/$TARGET_BASE"
  fi
  TARGET_ABS="$RESOLVED"

  # System temp dirs always allowed
  case "$TARGET_ABS" in
    /tmp/*|/var/folders/*|/private/tmp/*|/private/var/folders/*) return 0 ;;
  esac

  # Check against allowed paths
  for ALLOWED in "${ALLOWED_PATHS[@]}"; do
    case "$TARGET_ABS" in
      "$ALLOWED"/*|"$ALLOWED") return 0 ;;
    esac
  done

  return 1
}

for FP in "${FILE_PATHS[@]}"; do
  if ! check_path "$FP"; then
    REASON="Cross-repo write blocked by Pillar 1 guard. Target ($FP) is outside the active repo ($PROJECT_REAL). If intentional, open a session inside the target repo, or add the target's parent to .shared_writable in $MANIFEST."
    jq -n --arg reason "$REASON" '{
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: $reason
      }
    }'
    echo "[AgentOS / Pillar 1] $REASON" >&2
    exit 2
  fi
done

exit 0
