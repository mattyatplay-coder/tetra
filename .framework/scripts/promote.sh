#!/usr/bin/env bash
# promote.sh — Pillar 8 wrapper. Locates a slice plan, runs Reality-Checker
# against it, and emits a human-readable verdict.
#
# Usage:
#   promote.sh --slice-id <id> [--repo-path <dir>] [--base <ref>] [--head <ref>] [--plan-dir <dir>] [--json]
#
# Default plan-dir: <repo-path>/.gsd/plans
# Default base/head: only used if both set — passed to reality-check for secret scan
#
# Exit codes (inherited from reality-check.sh):
#   0 = PASS         — proceed with deploy_plan
#   1 = NEEDS_INFO   — plan missing inputs or file not found
#   2 = BLOCK        — concrete failure (status, kill, deploy, test, secret)
set -euo pipefail

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
RC_SCRIPT="$FRAMEWORK_DIR/scripts/reality-check.sh"

SLICE_ID=""
REPO_PATH="."
BASE_REF=""
HEAD_REF=""
PLAN_DIR=""
EMIT_JSON=0

while [ $# -gt 0 ]; do
  case "$1" in
    --slice-id) SLICE_ID="$2"; shift 2 ;;
    --repo-path) REPO_PATH="$2"; shift 2 ;;
    --base) BASE_REF="$2"; shift 2 ;;
    --head) HEAD_REF="$2"; shift 2 ;;
    --plan-dir) PLAN_DIR="$2"; shift 2 ;;
    --json) EMIT_JSON=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done

[ -z "$SLICE_ID" ] && { echo "ERROR: --slice-id required" >&2; exit 1; }
[ -x "$RC_SCRIPT" ] || { echo "ERROR: reality-check.sh not executable at $RC_SCRIPT" >&2; exit 1; }
command -v jq >/dev/null || { echo "ERROR: jq required" >&2; exit 1; }

REPO_REAL=$(cd "$REPO_PATH" 2>/dev/null && pwd -P) || { echo "ERROR: --repo-path not a directory: $REPO_PATH" >&2; exit 1; }
[ -z "$PLAN_DIR" ] && PLAN_DIR="$REPO_REAL/.gsd/plans"

PLAN_FILE="$PLAN_DIR/${SLICE_ID}.md"
if [ ! -f "$PLAN_FILE" ]; then
  if [ "$EMIT_JSON" -eq 1 ]; then
    jq -n --arg id "$SLICE_ID" --arg path "$PLAN_FILE" \
      '{verdict:"NEEDS_INFO", slice_id:$id, findings:[{severity:"needs_info", finding:("plan file not found: " + $path)}]}'
  else
    cat <<EOF
verdict:  NEEDS_INFO
slice:    $SLICE_ID

findings:
  - [needs_info] plan file not found: $PLAN_FILE

hint:
  Copy .framework/templates/slice-plan.md to $PLAN_FILE and fill it out.
EOF
  fi
  exit 1
fi

# Build reality-check invocation
RC_ARGS=( --plan-file "$PLAN_FILE" --repo-path "$REPO_REAL" )
if [ -n "$BASE_REF" ] && [ -n "$HEAD_REF" ]; then
  RC_ARGS+=( --base "$BASE_REF" --head "$HEAD_REF" )
fi

# Run reality-check; capture stdout (JSON) and exit code.
set +e
RC_OUTPUT=$("$RC_SCRIPT" "${RC_ARGS[@]}" 2>/tmp/promote-rc.err)
RC_EXIT=$?
set -e

if ! echo "$RC_OUTPUT" | jq -e . >/dev/null 2>&1; then
  echo "ERROR: reality-check did not emit valid JSON" >&2
  [ -s /tmp/promote-rc.err ] && cat /tmp/promote-rc.err >&2
  echo "raw output:" >&2
  echo "$RC_OUTPUT" >&2
  exit 1
fi

if [ "$EMIT_JSON" -eq 1 ]; then
  echo "$RC_OUTPUT"
  exit "$RC_EXIT"
fi

VERDICT=$(echo "$RC_OUTPUT" | jq -r '.verdict')
RETURNED_SLICE=$(echo "$RC_OUTPUT" | jq -r '.slice_id // ""')
FINDING_COUNT=$(echo "$RC_OUTPUT" | jq -r '.findings | length')

echo "verdict:  $VERDICT"
echo "slice:    ${RETURNED_SLICE:-$SLICE_ID}"
echo "plan:     $PLAN_FILE"
echo "repo:     $REPO_REAL"
echo ""

if [ "$FINDING_COUNT" -eq 0 ]; then
  echo "findings: (none)"
else
  echo "findings:"
  echo "$RC_OUTPUT" | jq -r '.findings[] | "  - [\(.severity)] \(.finding)"'
fi
echo ""

case "$VERDICT" in
  PASS)
    cat <<EOF
next steps:
  Follow the deploy_plan from $PLAN_FILE. Reality-Checker has cleared this slice.
  After deploy: flip status from 'promote-candidate' to 'done' in the plan and STATE.md.
EOF
    ;;
  NEEDS_INFO)
    cat <<EOF
next steps:
  Fill in the missing inputs above (most commonly: slice_id, test_command, or
  base/head refs). Re-run /promote when ready.
EOF
    ;;
  BLOCK)
    cat <<EOF
next steps:
  Fix every [block] finding above. Re-run /promote — Reality-Checker will not
  pass a slice until every blocker is resolved.
EOF
    ;;
esac

exit "$RC_EXIT"
