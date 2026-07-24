#!/usr/bin/env bash
# HB1 — Bash / destructive-command + protected-tool guard (PreToolUse).
#
# Blocks destructive shell commands and mutating RunPod MCP tool calls before
# they run. Two enforcement layers:
#   1) RunPod MCP tools (mcp__runpod__delete-*/update-*/stop-*): DENY if any
#      protected id (repos.json .protected_runpod_ids.ids, fallback ENDPOINT_B)
#      appears anywhere in tool_input. Enforces "never touch prod" at the tool layer.
#   2) Bash: scan the command for a danger table. Quote-aware so dangerous strings
#      inside inert quoted literals (e.g. a commit message) don't false-trip, while
#      command-substitution ($()/backticks) — which executes — IS scanned.
#
# Severity: BLOCK -> deny + exit 2 ; WARN -> stderr note + exit 0 (allow).
# Fail-open by design: no jq, empty command, or parse miss -> exit 0. We block on
# explicit danger matches, not on uncertainty (a guard that blocks everything gets
# disabled). The cost of a missed warn is low; the cost of a blocked prod-delete is high.
#
# Reads JSON on stdin: { tool_name, tool_input, tool_use_id }. Pure bash + jq, no node.
# macOS-safe: no \b word boundaries (BSD grep), POSIX classes only.
set -euo pipefail

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"
MANIFEST="$FRAMEWORK_DIR/repos.json"
PATTERNS="$FRAMEWORK_DIR/hooks/danger-patterns.txt"

PAYLOAD=$(cat 2>/dev/null || echo '{}')
command -v jq >/dev/null 2>&1 || exit 0
# Fail-open on malformed JSON (documented contract): if it isn't valid JSON, allow.
printf '%s' "$PAYLOAD" | jq -e . >/dev/null 2>&1 || exit 0

TOOL_NAME=$(echo "$PAYLOAD" | jq -r '.tool_name // ""')

# --- protected RunPod ids (manifest first, hardcoded fallback) ---
PROTECTED_IDS=$(jq -r '.protected_runpod_ids.ids[]?' "$MANIFEST" 2>/dev/null || true)
[ -z "$PROTECTED_IDS" ] && PROTECTED_IDS="ENDPOINT_B"

deny() {
  jq -n --arg reason "$1" '{hookSpecificOutput:{hookEventName:"PreToolUse",permissionDecision:"deny",permissionDecisionReason:$reason}}'
  echo "[AgentOS / bash-guard] BLOCKED: $1" >&2
  exit 2
}
warn() { echo "[AgentOS / bash-guard] WARNING: $1" >&2; }

# ---------- Layer 1: RunPod MCP tools ----------
case "$TOOL_NAME" in
  mcp__runpod__delete-*|mcp__runpod__update-*|mcp__runpod__stop-*|mcp__runpod__remove-*)
    VALUES=$(echo "$PAYLOAD" | jq -r '[.tool_input | .. | strings] | .[]' 2>/dev/null || true)
    for pid in $PROTECTED_IDS; do
      if printf '%s\n' "$VALUES" | grep -qF "$pid"; then
        deny "RunPod tool '$TOOL_NAME' targets protected id '$pid'. This endpoint is off-limits (STATE.md: never touch prod $pid). Use the sanctioned test endpoint ENDPOINT_A."
      fi
    done
    exit 0
    ;;
  Bash) ;;
  *) exit 0 ;;
esac

# ---------- Layer 2: Bash ----------
CMD=$(echo "$PAYLOAD" | jq -r '.tool_input.command // ""')
[ -z "$CMD" ] && exit 0

# Scan buffer = command with inert quoted literals removed (cuts commit-message
# false positives) + the inner text of any $()/backtick substitution (which runs).
STRIPPED=$(printf '%s' "$CMD" | sed -E "s/'[^']*'//g; s/\"[^\"]*\"//g")
SUBS=$(printf '%s' "$CMD" | grep -oE '\$\([^)]*\)|`[^`]*`' 2>/dev/null | sed -E 's/^\$\(//; s/\)$//; s/`//g' || true)
SCAN=$(printf '%s\n%s\n' "$STRIPPED" "$SUBS")
# eval / sh -c / xargs execute quoted content -> also scan the raw command
if printf '%s' "$STRIPPED" | grep -qE '(^|[[:space:]])(eval|xargs)([[:space:]]|$)|(ba|z)?sh[[:space:]]+-c'; then
  SCAN=$(printf '%s\n%s\n' "$SCAN" "$CMD")
fi

# (1) protected RunPod id referenced in a shell command
for pid in $PROTECTED_IDS; do
  if printf '%s' "$SCAN" | grep -qF "$pid"; then
    if printf '%s' "$SCAN" | grep -qiE '(delete|remove|terminate|update|stop|destroy)([[:space:]]|$)|-X[[:space:]]*(DELETE|PUT|PATCH|POST)'; then
      deny "Shell command references protected RunPod id '$pid' with a mutating verb. This endpoint is off-limits (never touch prod $pid). Use ENDPOINT_A for testing."
    else
      warn "Shell command references protected RunPod id '$pid'. Read-only is allowed, but verify you are not mutating it."
    fi
  fi
done

# (2) recursive rm — block on protected/home/root/system targets, warn otherwise.
# Detect a REAL recursive rm in SCAN (rm inside an inert quoted literal is already
# stripped out; rm preceded by a quote/`;`/`&` via eval/sh -c still counts — boundary
# is "not a word char", not just whitespace). Check the TARGET against the RAW command:
# a quoted protected path (rm -rf "/x/AgentOS") is still a real deletion.
if printf '%s' "$SCAN" | grep -qE '(^|[^[:alnum:]_])rm[[:space:]]+(-[[:alpha:]]*[rR]|--recursive)'; then
  if printf '%s' "$CMD" | grep -qE '(AgentOS|Workspace|--no-preserve-root|\$\{?HOME)' \
     || printf '%s' "$CMD" | grep -qE '(^|[^[:alnum:]_.])~(/|[[:space:]]|$)' \
     || printf '%s' "$CMD" | grep -qE 'rm[[:space:]]+([^[:space:]]+[[:space:]]+)*/([[:space:]]|$|\*)' \
     || printf '%s' "$CMD" | grep -qE '(^|[^[:alnum:]_])/(bin|sbin|etc|usr|lib|boot|opt|root|home|System|Applications|Library|Users)([/[:space:]]|$)'; then
    deny "Recursive rm targeting a protected/home/root/system path. Refusing. If this is a scratch dir, use an explicit /tmp path; otherwise run it yourself."
  else
    warn "Recursive rm detected (target not in protected paths) — allowed. Double-check the target before it runs."
  fi
fi

# (3) data-driven danger table (case-sensitive: -D vs -d matters)
if [ -f "$PATTERNS" ]; then
  while IFS=$'\t' read -r SEV RE REASON; do
    case "$SEV" in ''|'#'*) continue ;; esac
    [ -z "$RE" ] && continue
    if printf '%s' "$SCAN" | grep -qE "$RE"; then
      case "$SEV" in
        BLOCK) deny "$REASON" ;;
        WARN)  warn "$REASON" ;;
      esac
    fi
  done < "$PATTERNS"
fi

exit 0
