#!/usr/bin/env bash
# agent-audit.sh — compact quality ledger for specialist agents.
#
# Usage:
#   agent-audit.sh --write
#   agent-audit.sh --check
#   agent-audit.sh --json --check
#   agent-audit.sh --record --agent plan-reviewer --skill plan-review --slice S22 --verdict PROCEED ...

set -euo pipefail

WORKSPACE="${AGENTOS_WORKSPACE:-/Users/you/AgentOS}"
FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-$WORKSPACE/.framework}"
GSD_DIR="$WORKSPACE/.gsd"
RUNS_DIR="$GSD_DIR/agent-runs"
SCORECARDS_DIR="$GSD_DIR/agent-scorecards"
RUNS_FILE="$RUNS_DIR/runs.jsonl"
MODE="check"
FORMAT="text"

AGENT=""
SKILL=""
SLICE_ID=""
VERDICT=""
CITATION_STATUS="not_checked"
FINDINGS=0
ACCEPTED=0
REJECTED=0
UNVERIFIED=0
FILES_READ=0
RAW_DOCS_READ=0
MEMORY_SEARCH="false"
NOTES=""

KNOWN_AGENTS=(plan-reviewer code-reviewer ui-bughunt evidence-collector reality-checker researcher)
ISSUES=()
WARNINGS=()

add_issue() { ISSUES+=("$1"); }
add_warning() { WARNINGS+=("$1"); }

usage() {
  sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
}

while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE="check"; shift ;;
    --write) MODE="write"; shift ;;
    --record) MODE="record"; shift ;;
    --json) FORMAT="json"; shift ;;
    --workspace) WORKSPACE="$2"; FRAMEWORK_DIR="$WORKSPACE/.framework"; GSD_DIR="$WORKSPACE/.gsd"; RUNS_DIR="$GSD_DIR/agent-runs"; SCORECARDS_DIR="$GSD_DIR/agent-scorecards"; RUNS_FILE="$RUNS_DIR/runs.jsonl"; shift 2 ;;
    --agent) AGENT="$2"; shift 2 ;;
    --skill) SKILL="$2"; shift 2 ;;
    --slice) SLICE_ID="$2"; shift 2 ;;
    --verdict) VERDICT="$2"; shift 2 ;;
    --citation-status) CITATION_STATUS="$2"; shift 2 ;;
    --findings) FINDINGS="$2"; shift 2 ;;
    --accepted) ACCEPTED="$2"; shift 2 ;;
    --rejected) REJECTED="$2"; shift 2 ;;
    --unverified) UNVERIFIED="$2"; shift 2 ;;
    --files-read) FILES_READ="$2"; shift 2 ;;
    --raw-docs-read) RAW_DOCS_READ="$2"; shift 2 ;;
    --memory-search)
      case "$2" in yes|true|1) MEMORY_SEARCH="true" ;; no|false|0) MEMORY_SEARCH="false" ;; *) echo "agent-audit: --memory-search expects yes|no" >&2; exit 64 ;; esac
      shift 2
      ;;
    --notes) NOTES="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "agent-audit: unknown arg $1" >&2; exit 64 ;;
  esac
done

need_jq() {
  command -v jq >/dev/null 2>&1 || { echo "agent-audit: jq is required" >&2; exit 127; }
}

is_int() {
  case "$1" in ''|*[!0-9]*) return 1 ;; *) return 0 ;; esac
}

ensure_dirs() {
  mkdir -p "$RUNS_DIR" "$SCORECARDS_DIR"
  [ -f "$RUNS_FILE" ] || : > "$RUNS_FILE"
}

validate_record_args() {
  [ -n "$AGENT" ] || add_issue "--agent required for --record"
  [ -n "$SKILL" ] || add_issue "--skill required for --record"
  [ -n "$SLICE_ID" ] || add_issue "--slice required for --record"
  [ -n "$VERDICT" ] || add_issue "--verdict required for --record"
  case "$CITATION_STATUS" in verified|failed|not_checked|not_applicable) ;; *) add_issue "citation_status must be verified|failed|not_checked|not_applicable" ;; esac
  for pair in "findings:$FINDINGS" "accepted:$ACCEPTED" "rejected:$REJECTED" "unverified:$UNVERIFIED" "files_read:$FILES_READ" "raw_docs_read:$RAW_DOCS_READ"; do
    key="${pair%%:*}"
    value="${pair#*:}"
    is_int "$value" || add_issue "$key must be a non-negative integer"
  done
}

write_record() {
  need_jq
  ensure_dirs
  validate_record_args
  [ ${#ISSUES[@]} -eq 0 ] || return 2

  local ts
  ts="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  jq -cn \
    --arg ts "$ts" \
    --arg agent "$AGENT" \
    --arg skill "$SKILL" \
    --arg slice_id "$SLICE_ID" \
    --arg verdict "$VERDICT" \
    --arg citation_status "$CITATION_STATUS" \
    --arg notes "$NOTES" \
    --argjson findings "$FINDINGS" \
    --argjson accepted "$ACCEPTED" \
    --argjson rejected "$REJECTED" \
    --argjson unverified "$UNVERIFIED" \
    --argjson files_read "$FILES_READ" \
    --argjson raw_docs_read "$RAW_DOCS_READ" \
    --argjson memory_search "$MEMORY_SEARCH" \
    '{ts:$ts,agent:$agent,skill:$skill,slice_id:$slice_id,verdict:$verdict,citation_status:$citation_status,findings:$findings,accepted:$accepted,rejected:$rejected,unverified:$unverified,files_read:$files_read,raw_docs_read:$raw_docs_read,memory_search:$memory_search,notes:$notes}' \
    >> "$RUNS_FILE"
}

compile_scorecard_for_agent() {
  need_jq
  local agent="$1"
  local out="$SCORECARDS_DIR/${agent}.md"
  local tmp
  tmp=$(mktemp)
  if [ -f "$RUNS_FILE" ]; then
    jq -c --arg agent "$agent" 'select(.agent == $agent)' "$RUNS_FILE" > "$tmp" 2>/dev/null || true
  else
    : > "$tmp"
  fi

  local runs findings accepted rejected unverified citation_verified citation_failed citation_not_checked files_read raw_docs_read memory_search_runs
  runs=$(wc -l < "$tmp" | tr -d ' ')
  findings=$(jq -s 'map(.findings // 0) | add // 0' "$tmp")
  accepted=$(jq -s 'map(.accepted // 0) | add // 0' "$tmp")
  rejected=$(jq -s 'map(.rejected // 0) | add // 0' "$tmp")
  unverified=$(jq -s 'map(.unverified // 0) | add // 0' "$tmp")
  citation_verified=$(jq -s 'map(select(.citation_status == "verified")) | length' "$tmp")
  citation_failed=$(jq -s 'map(select(.citation_status == "failed")) | length' "$tmp")
  citation_not_checked=$(jq -s 'map(select(.citation_status == "not_checked")) | length' "$tmp")
  files_read=$(jq -s 'map(.files_read // 0) | add // 0' "$tmp")
  raw_docs_read=$(jq -s 'map(.raw_docs_read // 0) | add // 0' "$tmp")
  memory_search_runs=$(jq -s 'map(select(.memory_search == true)) | length' "$tmp")

  local now
  now="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  {
    echo "---"
    echo "agent: $agent"
    echo "last_compiled: $now"
    echo "runs: $runs"
    echo "---"
    echo ""
    echo "# Agent Scorecard: $agent"
    echo ""
    echo "## Summary"
    echo ""
    echo "- runs: $runs"
    echo "- findings: $findings"
    echo "- accepted: $accepted"
    echo "- rejected: $rejected"
    echo "- unverified: $unverified"
    echo "- citation_verified: $citation_verified"
    echo "- citation_failed: $citation_failed"
    echo "- citation_not_checked: $citation_not_checked"
    echo "- files_read: $files_read"
    echo "- raw_docs_read: $raw_docs_read"
    echo "- memory_search_runs: $memory_search_runs"
    echo ""
    echo "## Interpretation"
    echo ""
    if [ "$runs" -eq 0 ]; then
      echo "No runs recorded yet."
    else
      if [ "$citation_failed" -gt 0 ]; then
        echo "Citation failures recorded. Re-check future high-severity findings before acting."
      elif [ "$citation_not_checked" -gt 0 ]; then
        echo "Some runs skipped citation checks. Treat trend data as incomplete."
      else
        echo "All recorded citation statuses were verified or not applicable."
      fi
      if [ "$raw_docs_read" -gt 0 ]; then
        echo "Raw document reads occurred. Consider improving /memory-atlas bundles if this repeats."
      fi
    fi
    echo ""
    echo "## Recent Runs"
    echo ""
    if [ "$runs" -eq 0 ]; then
      echo "- none"
    else
      jq -r 'select(.agent == "'"$agent"'") | "- \(.ts) \(.slice_id) \(.skill) verdict=\(.verdict) citations=\(.citation_status) findings=\(.findings) accepted=\(.accepted) rejected=\(.rejected)"' "$RUNS_FILE" | tail -10
    fi
  } > "$out"
  rm -f "$tmp"
}

write_scorecards() {
  ensure_dirs
  for agent in "${KNOWN_AGENTS[@]}"; do
    compile_scorecard_for_agent "$agent"
  done
  {
    echo "# Agent Audit Scorecards"
    echo ""
    echo "Generated: $(date -u +"%Y-%m-%dT%H:%M:%SZ")"
    echo ""
    echo "Compact scorecards for specialist-agent quality and memory discipline."
    echo ""
    for agent in "${KNOWN_AGENTS[@]}"; do
      echo "- [$agent]($agent.md)"
    done
  } > "$SCORECARDS_DIR/index.md"
}

check_records() {
  need_jq
  [ -d "$GSD_DIR" ] || add_issue "missing dir: $GSD_DIR"
  [ -d "$RUNS_DIR" ] || add_issue "missing dir: $RUNS_DIR"
  [ -d "$SCORECARDS_DIR" ] || add_issue "missing dir: $SCORECARDS_DIR"
  [ -f "$RUNS_FILE" ] || add_issue "missing file: $RUNS_FILE"
  [ -f "$FRAMEWORK_DIR/templates/agent-run-record.json" ] || add_issue "missing template: agent-run-record.json"
  [ -f "$FRAMEWORK_DIR/templates/agent-scorecard.md" ] || add_issue "missing template: agent-scorecard.md"

  if [ -f "$RUNS_FILE" ] && [ -s "$RUNS_FILE" ]; then
    local line_no=0
    while IFS= read -r line; do
      line_no=$((line_no+1))
      if ! printf '%s\n' "$line" | jq -e . >/dev/null 2>&1; then
        add_issue "invalid JSON at $RUNS_FILE:$line_no"
        continue
      fi
      for key in ts agent skill slice_id verdict citation_status findings accepted rejected unverified files_read raw_docs_read memory_search notes; do
        if ! printf '%s\n' "$line" | jq -e "has(\"$key\")" >/dev/null; then
          add_issue "record missing key '$key' at $RUNS_FILE:$line_no"
        fi
      done
    done < "$RUNS_FILE"
  fi

  for agent in "${KNOWN_AGENTS[@]}"; do
    [ -f "$SCORECARDS_DIR/${agent}.md" ] || add_issue "missing scorecard: $SCORECARDS_DIR/${agent}.md"
  done
}

if [ "$MODE" = "record" ]; then
  write_record || true
  if [ ${#ISSUES[@]} -eq 0 ]; then
    write_scorecards
  fi
elif [ "$MODE" = "write" ]; then
  write_scorecards
fi

check_records

if [ "$FORMAT" = "json" ]; then
  printf '{"mode":"%s","issues":[' "$MODE"
  first=1
  for i in "${ISSUES[@]+"${ISSUES[@]}"}"; do
    [ $first -eq 0 ] && printf ','
    first=0
    esc=$(printf '%s' "$i" | sed 's/\\/\\\\/g; s/"/\\"/g')
    printf '"%s"' "$esc"
  done
  printf '],"warnings":['
  first=1
  for w in "${WARNINGS[@]+"${WARNINGS[@]}"}"; do
    [ $first -eq 0 ] && printf ','
    first=0
    esc=$(printf '%s' "$w" | sed 's/\\/\\\\/g; s/"/\\"/g')
    printf '"%s"' "$esc"
  done
  printf ']}\n'
else
  echo "agent-audit: $MODE"
  echo "runs:       $RUNS_FILE"
  echo "scorecards: $SCORECARDS_DIR"
  echo ""
  if [ ${#ISSUES[@]} -eq 0 ]; then
    echo "issues:    none"
  else
    echo "issues:"
    for i in "${ISSUES[@]}"; do echo "  - $i"; done
  fi
  if [ ${#WARNINGS[@]} -eq 0 ]; then
    echo "warnings:  none"
  else
    echo "warnings:"
    for w in "${WARNINGS[@]}"; do echo "  - $w"; done
  fi
fi

if [ ${#ISSUES[@]} -gt 0 ]; then
  exit 2
fi
