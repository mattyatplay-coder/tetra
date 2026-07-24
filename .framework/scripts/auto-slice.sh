#!/usr/bin/env bash
# auto-slice.sh — lifecycle-backed state bridge for the /auto-slice skill.
#
# Usage:
#   auto-slice.sh --slice-id S31-foo --goal "..." --init
#   auto-slice.sh --slice-id S31-foo --stage plan-review --status complete --artifact .gsd/tasks/S31-foo/artifacts/plan-review.md --mark
#   auto-slice.sh --slice-id S31-foo --next
#   auto-slice.sh --slice-id S31-foo --write
#   auto-slice.sh --slice-id S31-foo --check

set -euo pipefail

WORKSPACE="${AGENTOS_WORKSPACE:-/Users/you/AgentOS}"
SLICE_ID=""
GOAL=""
MODE="next"
AUTO_STAGE=""
STATUS=""
ARTIFACTS=()
NOTE=""
SKIP_REASON=""
FORMAT="text"

while [ $# -gt 0 ]; do
  case "$1" in
    --workspace) WORKSPACE="$2"; shift 2 ;;
    --slice-id) SLICE_ID="$2"; shift 2 ;;
    --goal) GOAL="$2"; shift 2 ;;
    --init) MODE="init"; shift ;;
    --mark) MODE="mark"; shift ;;
    --next) MODE="next"; shift ;;
    --write) MODE="write"; shift ;;
    --check) MODE="check"; shift ;;
    --json) FORMAT="json"; shift ;;
    --stage) AUTO_STAGE="$2"; shift 2 ;;
    --status) STATUS="$2"; shift 2 ;;
    --artifact) ARTIFACTS+=("$2"); shift 2 ;;
    --note) NOTE="$2"; shift 2 ;;
    --skip-reason) SKIP_REASON="$2"; shift 2 ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "auto-slice: unknown arg $1" >&2; exit 64 ;;
  esac
done

[ -n "$SLICE_ID" ] || { echo "auto-slice: --slice-id is required" >&2; exit 64; }
command -v jq >/dev/null 2>&1 || { echo "auto-slice: jq is required" >&2; exit 127; }

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-$WORKSPACE/.framework}"
TASK_LIFECYCLE="$FRAMEWORK_DIR/scripts/task-lifecycle.sh"
TASK_DIR="$WORKSPACE/.gsd/tasks/$SLICE_ID"
LIFECYCLE_JSON="$TASK_DIR/lifecycle.json"

[ -x "$TASK_LIFECYCLE" ] || { echo "auto-slice: missing executable task-lifecycle.sh at $TASK_LIFECYCLE" >&2; exit 1; }

map_stage() {
  case "$1" in
    intake|0|stage-0) echo "intake" ;;
    recall|context|memory|stage-1) echo "recall" ;;
    research|stage-2) echo "research" ;;
    plan|stage-3) echo "plan" ;;
    plan-review|plan_review|review-plan|stage-4) echo "plan_review" ;;
    implementation|implement|execute|stage-5) echo "implementation" ;;
    code-review|code_review|stage-6) echo "code_review" ;;
    bughunt|bughunt-ui|ui-bughunt|stage-7) echo "bughunt" ;;
    verification|verify|promote|reality-check|stage-8) echo "verification" ;;
    milestone|handoff|stage-9) echo "milestone" ;;
    user-review|user_review|ready|stage-10) echo "user_review" ;;
    *) return 1 ;;
  esac
}

ordered_stages=(
  intake
  recall
  research
  plan
  plan_review
  implementation
  code_review
  bughunt
  verification
  milestone
  user_review
)

ensure_lifecycle() {
  if [ ! -f "$LIFECYCLE_JSON" ]; then
    "$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" --goal "$GOAL" --init >/dev/null
  fi
}

mark_stage() {
  ensure_lifecycle
  [ -n "$AUTO_STAGE" ] || { echo "auto-slice: --stage is required for --mark" >&2; exit 64; }
  [ -n "$STATUS" ] || { echo "auto-slice: --status is required for --mark" >&2; exit 64; }

  local lifecycle_stage
  lifecycle_stage=$(map_stage "$AUTO_STAGE") || { echo "auto-slice: unknown stage '$AUTO_STAGE'" >&2; exit 64; }

  if [ "${#ARTIFACTS[@]}" -eq 0 ]; then
    "$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" \
      --mark --stage "$lifecycle_stage" --status "$STATUS" \
      --note "$NOTE" --skip-reason "$SKIP_REASON"
  else
    local artifact first=1
    for artifact in "${ARTIFACTS[@]}"; do
      if [ "$first" -eq 1 ]; then
        "$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" \
          --mark --stage "$lifecycle_stage" --status "$STATUS" \
          --artifact "$artifact" --note "$NOTE" --skip-reason "$SKIP_REASON"
        first=0
      else
        "$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" \
          --mark --stage "$lifecycle_stage" --status "$STATUS" \
          --artifact "$artifact"
      fi
    done
  fi
}

next_stage() {
  ensure_lifecycle
  local stage status
  for stage in "${ordered_stages[@]}"; do
    status=$(jq -r --arg stage "$stage" '.stages[$stage].status // "pending"' "$LIFECYCLE_JSON")
    if [ "$status" != "complete" ] && [ "$status" != "skipped" ]; then
      if [ "$FORMAT" = "json" ]; then
        jq -n --arg slice_id "$SLICE_ID" --arg stage "$stage" --arg status "$status" \
          '{slice_id:$slice_id,next_stage:$stage,status:$status}'
      else
        echo "auto-slice: next"
        echo "slice: $SLICE_ID"
        echo "next_stage: $stage"
        echo "status: $status"
      fi
      return 0
    fi
  done

  if [ "$FORMAT" = "json" ]; then
    jq -n --arg slice_id "$SLICE_ID" '{slice_id:$slice_id,next_stage:null,status:"complete"}'
  else
    echo "auto-slice: next"
    echo "slice: $SLICE_ID"
    echo "next_stage: none"
    echo "status: complete"
  fi
}

case "$MODE" in
  init)
    "$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" --goal "$GOAL" --init
    ;;
  mark)
    mark_stage
    ;;
  next)
    next_stage
    ;;
  write)
    "$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" --write
    ;;
  check)
    if [ "$FORMAT" = "json" ]; then
      "$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" --json --check
    else
      "$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" --check
    fi
    ;;
esac
