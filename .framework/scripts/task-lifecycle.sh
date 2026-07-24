#!/usr/bin/env bash
# task-lifecycle.sh — file-backed lifecycle/evidence binder for a slice.
#
# Usage:
#   task-lifecycle.sh --slice-id S30-foo --init --goal "..."
#   task-lifecycle.sh --slice-id S30-foo --mark --stage recall --status complete --artifact .gsd/memory-bundles/foo.md --note "..."
#   task-lifecycle.sh --slice-id S30-foo --write
#   task-lifecycle.sh --slice-id S30-foo --check
#   task-lifecycle.sh --slice-id S30-foo --check --read-only
#   task-lifecycle.sh --slice-id S30-foo --json --check

set -euo pipefail

WORKSPACE="${AGENTOS_WORKSPACE:-/Users/you/AgentOS}"
SLICE_ID=""
GOAL=""
MODE="check"
FORMAT="text"
STAGE=""
STATUS=""
ARTIFACT=""
NOTE=""
SKIP_REASON=""
READ_ONLY=0

while [ $# -gt 0 ]; do
  case "$1" in
    --workspace) WORKSPACE="$2"; shift 2 ;;
    --slice-id) SLICE_ID="$2"; shift 2 ;;
    --goal) GOAL="$2"; shift 2 ;;
    --init) MODE="init"; shift ;;
    --mark) MODE="mark"; shift ;;
    --write) MODE="write"; shift ;;
    --check) MODE="check"; shift ;;
    --read-only) READ_ONLY=1; shift ;;
    --json) FORMAT="json"; shift ;;
    --stage) STAGE="$2"; shift 2 ;;
    --status) STATUS="$2"; shift 2 ;;
    --artifact) ARTIFACT="$2"; shift 2 ;;
    --note) NOTE="$2"; shift 2 ;;
    --skip-reason) SKIP_REASON="$2"; shift 2 ;;
    -h|--help) sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "task-lifecycle: unknown arg $1" >&2; exit 64 ;;
  esac
done

[ -n "$SLICE_ID" ] || { echo "task-lifecycle: --slice-id is required" >&2; exit 64; }
command -v jq >/dev/null 2>&1 || { echo "task-lifecycle: jq is required" >&2; exit 127; }

GSD_DIR="$WORKSPACE/.gsd"
TASK_DIR="$GSD_DIR/tasks/$SLICE_ID"
LIFECYCLE_JSON="$TASK_DIR/lifecycle.json"
LIFECYCLE_LOCK_DIR="$TASK_DIR/lifecycle.json.lock"
REPORT_MD="$TASK_DIR/lifecycle.md"
PLAN_PATH="$GSD_DIR/plans/$SLICE_ID.md"

REQUIRED_STAGES=(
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

now_utc() { date -u +"%Y-%m-%dT%H:%M:%SZ"; }

cleanup_lifecycle_lock() {
  if [ "${LIFECYCLE_LOCK_ACQUIRED:-0}" -eq 1 ]; then
    rm -f "$LIFECYCLE_LOCK_DIR/pid" 2>/dev/null || true
    rmdir "$LIFECYCLE_LOCK_DIR" 2>/dev/null || true
    LIFECYCLE_LOCK_ACQUIRED=0
  fi
}

acquire_lifecycle_lock() {
  mkdir -p "$TASK_DIR"
  local attempts pid
  attempts=0
  while ! mkdir "$LIFECYCLE_LOCK_DIR" 2>/dev/null; do
    pid=""
    if [ -f "$LIFECYCLE_LOCK_DIR/pid" ]; then
      pid="$(cat "$LIFECYCLE_LOCK_DIR/pid" 2>/dev/null || true)"
    fi
    if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
      rm -rf "$LIFECYCLE_LOCK_DIR"
      continue
    fi
    attempts=$((attempts + 1))
    if [ -z "$pid" ] && [ "$attempts" -ge 20 ]; then
      rmdir "$LIFECYCLE_LOCK_DIR" 2>/dev/null || true
      continue
    fi
    if [ "$attempts" -ge 200 ]; then
      echo "task-lifecycle: lifecycle is locked: $LIFECYCLE_LOCK_DIR" >&2
      return 75
    fi
    sleep 0.05
  done
  LIFECYCLE_LOCK_ACQUIRED=1
  printf '%s\n' "$$" > "$LIFECYCLE_LOCK_DIR/pid"
}

with_lifecycle_lock() {
  acquire_lifecycle_lock
  trap cleanup_lifecycle_lock EXIT INT TERM
  set +e
  "$@"
  local status=$?
  set -e
  cleanup_lifecycle_lock
  trap - EXIT INT TERM
  return "$status"
}

atomic_write_from_stdin() {
  local target tmp
  target="$1"
  mkdir -p "$(dirname "$target")"
  tmp="$target.tmp-$$"
  cat > "$tmp"
  mv "$tmp" "$target"
}

json_escape() {
  jq -Rn --arg v "$1" '$v'
}

stage_allowed() {
  local s="$1"
  for allowed in "${REQUIRED_STAGES[@]}"; do
    [ "$s" = "$allowed" ] && return 0
  done
  return 1
}

seed_json() {
  mkdir -p "$TASK_DIR/artifacts"
  local now goal_json
  now="$(now_utc)"
  goal_json=$(json_escape "$GOAL")
  {
    echo "{"
    echo "  \"schema_version\": 1,"
    echo "  \"slice_id\": \"$SLICE_ID\","
    echo "  \"goal\": $goal_json,"
    echo "  \"created_at\": \"$now\","
    echo "  \"updated_at\": \"$now\","
    echo "  \"ready_for_user_review\": false,"
    echo "  \"stages\": {"
    local first=1
    for stage in "${REQUIRED_STAGES[@]}"; do
      [ "$first" -eq 0 ] && echo ","
      first=0
      printf '    "%s": {"status":"pending","artifacts":[],"notes":[],"skip_reason":""}' "$stage"
    done
    echo ""
    echo "  }"
    echo "}"
  } | atomic_write_from_stdin "$LIFECYCLE_JSON"
}

ensure_json() {
  if [ ! -f "$LIFECYCLE_JSON" ]; then
    if [ "$READ_ONLY" -eq 1 ]; then
      echo "task-lifecycle: missing lifecycle binder: $LIFECYCLE_JSON" >&2
      exit 2
    fi
    seed_json
  fi
}

mark_stage() {
  ensure_json
  [ -n "$STAGE" ] || { echo "task-lifecycle: --stage is required for --mark" >&2; exit 64; }
  stage_allowed "$STAGE" || { echo "task-lifecycle: unknown stage '$STAGE'" >&2; exit 64; }
  case "$STATUS" in
    pending|in_progress|complete|skipped|blocked) ;;
    "") echo "task-lifecycle: --status is required for --mark" >&2; exit 64 ;;
    *) echo "task-lifecycle: invalid --status '$STATUS'" >&2; exit 64 ;;
  esac

  local now tmp
  now="$(now_utc)"
  tmp="$LIFECYCLE_JSON.tmp-$$"
  jq \
    --arg stage "$STAGE" \
    --arg status "$STATUS" \
    --arg artifact "$ARTIFACT" \
    --arg note "$NOTE" \
    --arg skip_reason "$SKIP_REASON" \
    --arg now "$now" \
    '
      .updated_at = $now
      | .ready_for_user_review = false
      | .stages[$stage].status = $status
      | if $artifact != "" then .stages[$stage].artifacts += [$artifact] else . end
      | if $note != "" then .stages[$stage].notes += [$note] else . end
      | if $skip_reason != "" then .stages[$stage].skip_reason = $skip_reason else . end
    ' "$LIFECYCLE_JSON" > "$tmp"
  mv "$tmp" "$LIFECYCLE_JSON"
}

check_lifecycle() {
  ensure_json
  local blockers=()
  local warnings=()

  [ -f "$PLAN_PATH" ] || blockers+=("missing plan: $PLAN_PATH")

  for stage in "${REQUIRED_STAGES[@]}"; do
    local status artifact_count skip_reason
    status=$(jq -r --arg stage "$stage" '.stages[$stage].status // "missing"' "$LIFECYCLE_JSON")
    artifact_count=$(jq -r --arg stage "$stage" '(.stages[$stage].artifacts // []) | length' "$LIFECYCLE_JSON")
    skip_reason=$(jq -r --arg stage "$stage" '.stages[$stage].skip_reason // ""' "$LIFECYCLE_JSON")

    case "$status" in
      complete)
        if [ "$artifact_count" -eq 0 ]; then
          blockers+=("$stage complete but has no artifact")
        fi
        ;;
      skipped)
        if [ "$stage" = "bughunt" ] || [ "$stage" = "research" ] || [ "$stage" = "implementation" ] || [ "$stage" = "code_review" ]; then
          [ -n "$skip_reason" ] || blockers+=("$stage skipped without skip_reason")
        else
          blockers+=("$stage cannot be skipped")
        fi
        ;;
      pending|in_progress|blocked|missing)
        blockers+=("$stage is $status")
        ;;
      *)
        blockers+=("$stage has invalid status: $status")
        ;;
    esac

    if [ "$artifact_count" -gt 0 ]; then
      while IFS= read -r artifact; do
        [ -z "$artifact" ] && continue
        case "$artifact" in
          /*) [ -e "$artifact" ] || warnings+=("$stage artifact missing on disk: $artifact") ;;
          *) [ -e "$WORKSPACE/$artifact" ] || warnings+=("$stage artifact missing on disk: $artifact") ;;
        esac
      done < <(jq -r --arg stage "$stage" '.stages[$stage].artifacts[]? // empty' "$LIFECYCLE_JSON")
    fi
  done

  if [ ${#blockers[@]} -eq 0 ]; then
    local currently_ready
    currently_ready=$(jq -r '.ready_for_user_review // false' "$LIFECYCLE_JSON")
    if [ "$currently_ready" != "true" ] && [ "$READ_ONLY" -eq 0 ]; then
      local tmp now
      tmp="$LIFECYCLE_JSON.tmp-$$"
      now="$(now_utc)"
      jq --arg now "$now" '.updated_at = $now | .ready_for_user_review = true' "$LIFECYCLE_JSON" > "$tmp"
      mv "$tmp" "$LIFECYCLE_JSON"
    fi
  fi

  json_from_array() {
    if [ "$#" -eq 0 ]; then
      printf '[]'
    else
      printf '%s\n' "$@" | jq -R . | jq -s .
    fi
  }

  if [ "$FORMAT" = "json" ]; then
    local blockers_json warnings_json
    blockers_json="[]"
    warnings_json="[]"
    if [ ${#blockers[@]} -gt 0 ]; then
      blockers_json="$(json_from_array "${blockers[@]}")"
    fi
    if [ ${#warnings[@]} -gt 0 ]; then
      warnings_json="$(json_from_array "${warnings[@]}")"
    fi
    jq -n \
      --arg slice_id "$SLICE_ID" \
      --arg task_dir "$TASK_DIR" \
      --argjson blockers "$blockers_json" \
      --argjson warnings "$warnings_json" \
      '{slice_id:$slice_id, task_dir:$task_dir, ready_for_user_review:($blockers|length == 0), blockers:$blockers, warnings:$warnings}'
  else
    echo "task-lifecycle: check"
    echo "slice: $SLICE_ID"
    echo "task_dir: $TASK_DIR"
    echo ""
    echo "ready_for_user_review: $([ ${#blockers[@]} -eq 0 ] && echo true || echo false)"
    echo ""
    echo "blockers:"
    if [ ${#blockers[@]} -eq 0 ]; then echo "  - none"; else for x in "${blockers[@]}"; do echo "  - $x"; done; fi
    echo "warnings:"
    if [ ${#warnings[@]} -eq 0 ]; then echo "  - none"; else for x in "${warnings[@]}"; do echo "  - $x"; done; fi
  fi

  [ ${#blockers[@]} -eq 0 ]
}

write_report() {
  ensure_json
  mkdir -p "$TASK_DIR"
  {
    echo "# Task Lifecycle: $SLICE_ID"
    echo ""
    echo "- Goal: $(jq -r '.goal // ""' "$LIFECYCLE_JSON")"
    echo "- Ready for user review: $(jq -r '.ready_for_user_review' "$LIFECYCLE_JSON")"
    echo "- Updated: $(jq -r '.updated_at' "$LIFECYCLE_JSON")"
    echo ""
    echo "## Stages"
    echo ""
    echo "| Stage | Status | Artifacts | Notes |"
    echo "|---|---:|---:|---:|"
    for stage in "${REQUIRED_STAGES[@]}"; do
      local status artifacts notes
      status=$(jq -r --arg stage "$stage" '.stages[$stage].status' "$LIFECYCLE_JSON")
      artifacts=$(jq -r --arg stage "$stage" '(.stages[$stage].artifacts // []) | length' "$LIFECYCLE_JSON")
      notes=$(jq -r --arg stage "$stage" '(.stages[$stage].notes // []) | length' "$LIFECYCLE_JSON")
      echo "| $stage | $status | $artifacts | $notes |"
    done
  } | atomic_write_from_stdin "$REPORT_MD"
  echo "task-lifecycle: wrote $REPORT_MD"
}

init_lifecycle() {
  if [ -f "$LIFECYCLE_JSON" ]; then
    echo "task-lifecycle: already exists: $LIFECYCLE_JSON"
  else
    seed_json
    echo "task-lifecycle: initialized $TASK_DIR"
  fi
}

case "$MODE" in
  init)
    with_lifecycle_lock init_lifecycle
    ;;
  mark)
    with_lifecycle_lock mark_stage
    ;;
  write)
    with_lifecycle_lock write_report
    ;;
  check)
    with_lifecycle_lock check_lifecycle
    ;;
esac
