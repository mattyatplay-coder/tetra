#!/usr/bin/env bash
# Inject the FF5 communication and implementation defaults before each session turn.
set -euo pipefail

cat >/dev/null
CONTEXT="FF5 session defaults: Caveman full and Ponytail ultra are active. Apply Caveman concise-output rules and Ponytail YAGNI/minimal-diff rules unless the user explicitly changes either mode."
if [ "${FF5_GOVERNANCE_LEDGER:-}" = "" ]; then
  # W7: bare `claude` launch — no managed env was exported. Fine for
  # FF5-internal workflow/harness work; product work must relaunch managed.
  CONTEXT="$CONTEXT UNMANAGED SESSION: no FF5_GOVERNANCE_LEDGER in the environment, so this session was not started via ./ff5 claude. FF5-internal (control-plane) work is fine here; any product/target-repo work must be relaunched through ./ff5 claude --target-repo <repo> --slice-id <id> --evidence-dir <dir> so governance, worktree, and env wiring are in place."
fi
if command -v jq >/dev/null 2>&1; then
  jq -cn --arg c "$CONTEXT" '{hookSpecificOutput: {hookEventName: "SessionStart", additionalContext: $c}}'
else
  printf '{"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":"%s"}}\n' "$CONTEXT"
fi
