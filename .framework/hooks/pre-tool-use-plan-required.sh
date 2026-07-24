#!/usr/bin/env bash
# PreToolUse hook (Pillar 2-ish): require an active slice plan before code edits.
#
# Blocks Edit/Write/NotebookEdit/apply_patch on source-code files when:
#   1) the active repo has a .gsd/STATE.md with an `active_slice:` frontmatter,
#   2) AND a corresponding .gsd/plans/<active_slice>.md exists with status: in-progress,
#   3) BUT the target file is a code file (not docs, configs, framework, vault, etc.).
#
# Permissive by default: missing STATE.md, missing active_slice, non-code paths
# all PASS THROUGH. The intent is to make planning mandatory for product code,
# not to be a nuisance for docs/config/framework work.
#
# Supports both Claude Code (file_path in tool_input) and Codex (file paths
# embedded in apply_patch command text).
#
# Reads JSON payload on stdin: { tool_name, tool_input, tool_use_id }
# Returns JSON on stdout + exit 2 to deny; exit 0 to allow.
set -euo pipefail

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"

PAYLOAD=$(cat 2>/dev/null || echo '{}')
if ! command -v jq >/dev/null 2>&1; then
  exit 0  # graceful no-op without jq
fi

TOOL_NAME=$(echo "$PAYLOAD" | jq -r '.tool_name // ""')
case "$TOOL_NAME" in
  Edit|Write|NotebookEdit|apply_patch) ;;
  *) exit 0 ;;
esac

PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$PWD}"

# --- Collect file paths ---
FILE_PATHS=()

if [ "$TOOL_NAME" = "apply_patch" ]; then
  PATCH_TEXT=$(echo "$PAYLOAD" | jq -r '.tool_input.command // ""')
  if [ -n "$PATCH_TEXT" ]; then
    while IFS= read -r line; do
      case "$line" in
        "*** Add File: "*|"*** Update File: "*|"*** Delete File: "*)
          REL_PATH="${line#*File: }"
          REL_PATH=$(echo "$REL_PATH" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
          [ -n "$REL_PATH" ] && FILE_PATHS+=("$REL_PATH")
          ;;
      esac
    done <<< "$PATCH_TEXT"
  fi
else
  FP=$(echo "$PAYLOAD" | jq -r '.tool_input.file_path // ""')
  [ -n "$FP" ] && FILE_PATHS+=("$FP")
fi

[ "${#FILE_PATHS[@]}" -eq 0 ] && exit 0

# --- Check if ANY file path is a non-exempt source-code file ---
is_source_code() {
  local fp="$1"

  # Path-based exemptions (substring match, fast)
  case "$fp" in
    */.framework/*)        return 1 ;;
    */.gsd/*)              return 1 ;;
    */.claude/*)           return 1 ;;
    */.codex/*)            return 1 ;;
    */.agents/*)           return 1 ;;
    */AgentOS-vault/*)   return 1 ;;
    */docs/*)              return 1 ;;
    */node_modules/*)      return 1 ;;
    */.git/*)              return 1 ;;
    /tmp/*|/var/folders/*|/private/tmp/*|/private/var/folders/*) return 1 ;;
  esac

  # Extension-based exemptions (config, docs, lockfiles)
  local base
  base=$(basename "$fp")
  case "$base" in
    *.md|*.txt|*.yaml|*.yml|*.toml|*.lock|*.json|*.jsonc) return 1 ;;
    .gitignore|.gitattributes|.npmrc|.nvmrc|.editorconfig|.prettierrc*|.eslintrc*) return 1 ;;
    CHANGELOG*|README*|LICENSE*|CLAUDE.md|CONTEXT.md|AGENTS.md|HANDOFF.md|STATE.md|ROADMAP.md) return 1 ;;
  esac

  # Only enforce on recognized source-code extensions
  case "$base" in
    *.ts|*.tsx|*.js|*.jsx|*.mjs|*.cjs|*.py|*.go|*.rs|*.java|*.kt|*.swift|*.c|*.cpp|*.h|*.hpp|*.rb|*.php|*.sh|*.bash|*.zsh|*.lua|*.dart|*.vue|*.svelte|*.glsl|*.wgsl|*.metal|*.hlsl) return 0 ;;
    *) return 1 ;;
  esac
}

HAS_SOURCE_CODE=0
FIRST_SOURCE_FILE=""
for fp in "${FILE_PATHS[@]}"; do
  if is_source_code "$fp"; then
    HAS_SOURCE_CODE=1
    FIRST_SOURCE_FILE="$fp"
    break
  fi
done

[ "$HAS_SOURCE_CODE" -eq 0 ] && exit 0

# ---------- Active-slice resolution ----------

STATE_FILE="$PROJECT_DIR/.gsd/STATE.md"

# No STATE.md → unmanaged repo, allow (ad-hoc mode)
[ ! -f "$STATE_FILE" ] && exit 0

# Extract active_slice from YAML frontmatter (first ---..--- block)
ACTIVE_SLICE=$(awk '
  /^---$/ { fm=!fm; next }
  fm && /^active_slice:/ {
    sub(/^active_slice:[[:space:]]*/, "")
    gsub(/^["'"'"']|["'"'"']$/, "")
    print
    exit
  }
' "$STATE_FILE")

# No active_slice set → first-run or between slices, allow with a warning
if [ -z "$ACTIVE_SLICE" ] || [ "$ACTIVE_SLICE" = "null" ] || [ "$ACTIVE_SLICE" = "NONE" ]; then
  echo "[AgentOS / plan-required] No active_slice in $STATE_FILE — allowing $FIRST_SOURCE_FILE but recommend setting active_slice before substantial work." >&2
  exit 0
fi

PLAN_FILE="$PROJECT_DIR/.gsd/plans/$ACTIVE_SLICE.md"

# Plan file missing → block with actionable message
if [ ! -f "$PLAN_FILE" ]; then
  REASON="Plan required: STATE.md declares active_slice=$ACTIVE_SLICE but $PLAN_FILE does not exist. Run \`/plan $ACTIVE_SLICE\` (or copy .framework/templates/slice-plan.md → \$PLAN_FILE) before editing source code. Permissive paths (docs/, .framework/, *.md, configs) are unaffected."
  jq -n --arg reason "$REASON" '{
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: $reason
    }
  }'
  echo "[AgentOS / plan-required] $REASON" >&2
  exit 2
fi

# Plan exists — check status
PLAN_STATUS=$(awk '
  /^---$/ { fm=!fm; next }
  fm && /^status:/ {
    sub(/^status:[[:space:]]*/, "")
    gsub(/^["'"'"']|["'"'"']$/, "")
    print
    exit
  }
' "$PLAN_FILE")

case "$PLAN_STATUS" in
  in-progress|in_progress|planning|active)
    exit 0  # all good
    ;;
  promote-candidate)
    echo "[AgentOS / plan-required] WARNING: $ACTIVE_SLICE is status=promote-candidate. Code edits at this stage are unusual — finish promotion or flip status back to in-progress." >&2
    exit 0  # warn but allow
    ;;
  done|shipped|closed|killed)
    REASON="Plan $ACTIVE_SLICE is status=$PLAN_STATUS (closed). Update STATE.md active_slice to a new in-progress slice before editing source code."
    jq -n --arg reason "$REASON" '{
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: $reason
      }
    }'
    echo "[AgentOS / plan-required] $REASON" >&2
    exit 2
    ;;
  "")
    REASON="Plan $PLAN_FILE has no status: field in frontmatter. Required values: in-progress | promote-candidate | done."
    jq -n --arg reason "$REASON" '{
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: $reason
      }
    }'
    echo "[AgentOS / plan-required] $REASON" >&2
    exit 2
    ;;
  *)
    echo "[AgentOS / plan-required] WARNING: unknown plan status '$PLAN_STATUS' for $ACTIVE_SLICE — allowing edit anyway." >&2
    exit 0
    ;;
esac
