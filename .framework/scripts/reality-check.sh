#!/usr/bin/env bash
# reality-check.sh — Pillar 5/8. Evaluates a slice for dev->prod promotion readiness.
# Refuses (exit 2) on: missing kill_criteria, missing deploy_plan, failing tests,
# secret material in diff. Returns verdict + findings as JSON on stdout.
#
# Usage:
#   reality-check.sh --plan-file <path> [--repo-path <dir>] [--base <ref>] [--head <ref>]
#   reality-check.sh --plan-json - [--repo-path <dir>] [--base <ref>] [--head <ref>]    # plan on stdin
#
# Exit codes:
#   0 = PASS
#   1 = NEEDS_INFO  (missing inputs, ambiguous)
#   2 = BLOCK       (concrete failure)
set -euo pipefail

PLAN_FILE=""
PLAN_JSON_STDIN=0
REPO_PATH="."
BASE_REF=""
HEAD_REF=""
FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-$(cd "$(dirname "$0")/.." && pwd)}"
LIFECYCLE_SCRIPT="$FRAMEWORK_DIR/scripts/task-lifecycle.sh"

while [ $# -gt 0 ]; do
  case "$1" in
    --plan-file)  PLAN_FILE="$2"; shift 2 ;;
    --plan-json)  [ "$2" = "-" ] && PLAN_JSON_STDIN=1; shift 2 ;;
    --repo-path)  REPO_PATH="$2"; shift 2 ;;
    --base)       BASE_REF="$2"; shift 2 ;;
    --head)       HEAD_REF="$2"; shift 2 ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done

command -v jq >/dev/null || { echo '{"verdict":"NEEDS_INFO","reason":"jq not installed"}'; exit 1; }

# ---------- 1. Load plan into a normalized JSON ----------
load_plan_from_md() {
  # Extract YAML frontmatter, parse the keys we care about, emit JSON.
  awk 'BEGIN{f=0} /^---[[:space:]]*$/{f=!f; if(!f)exit; next} f{print}' "$1" \
    | python3 -c '
import sys, json, re
text = sys.stdin.read()
out = {"slice_id": "", "status": "", "kill_criteria": [], "deploy_plan": [], "test_command": ""}
key = None
for line in text.splitlines():
    m = re.match(r"^([a-z_]+):\s*(.*)$", line)
    if m:
        key = m.group(1); val = m.group(2).strip()
        if key in ("kill_criteria", "deploy_plan"):
            if val and val != "[]":
                out[key] = []  # ignore inline; expect block below
            else:
                out[key] = []
            continue
        if key in out: out[key] = val.strip("\"").strip("'"'"'")
        continue
    m2 = re.match(r"^\s*-\s*(.+)$", line)
    if m2 and key in ("kill_criteria", "deploy_plan"):
        out[key].append(m2.group(1).strip().strip("\"").strip("'"'"'"))
print(json.dumps(out))
'
}

if [ -n "$PLAN_FILE" ]; then
  case "$PLAN_FILE" in
    *.json) PLAN=$(cat "$PLAN_FILE") ;;
    *.md|*.markdown) PLAN=$(load_plan_from_md "$PLAN_FILE") ;;
    *) echo '{"verdict":"NEEDS_INFO","reason":"plan file must be .json or .md"}'; exit 1 ;;
  esac
elif [ "$PLAN_JSON_STDIN" -eq 1 ]; then
  PLAN=$(cat)
else
  echo '{"verdict":"NEEDS_INFO","reason":"need --plan-file or --plan-json -"}'
  exit 1
fi

if ! echo "$PLAN" | jq -e . >/dev/null 2>&1; then
  echo '{"verdict":"NEEDS_INFO","reason":"plan did not parse to JSON"}'
  exit 1
fi

SLICE_ID=$(echo "$PLAN" | jq -r '.slice_id // ""')
STATUS=$(echo "$PLAN" | jq -r '.status // ""')
KILL_COUNT=$(echo "$PLAN" | jq -r '.kill_criteria // [] | length')
DEPLOY_COUNT=$(echo "$PLAN" | jq -r '.deploy_plan // [] | length')
TEST_CMD=$(echo "$PLAN" | jq -r '.test_command // ""')

# ---------- 2. Run checks ----------
findings=()
verdict="PASS"

add_finding() {
  local severity="$1" msg="$2"
  findings+=("$(jq -n --arg s "$severity" --arg m "$msg" '{severity:$s, finding:$m}')")
  case "$severity" in
    block) verdict="BLOCK" ;;
    needs_info) [ "$verdict" = "PASS" ] && verdict="NEEDS_INFO" ;;
  esac
}

[ -z "$SLICE_ID" ] && add_finding needs_info "plan missing slice_id"
[ "$STATUS" != "promote-candidate" ] && add_finding block "status is '${STATUS:-<empty>}', expected 'promote-candidate'"
[ "$KILL_COUNT" -lt 1 ] && add_finding block "no kill_criteria entries"
[ "$DEPLOY_COUNT" -lt 1 ] && add_finding block "no deploy_plan steps"

# Lifecycle evidence gate: promotion must have a per-task evidence binder.
# Do a cheap existence check first so Reality-Checker does not create binders
# as a side effect. Then run task-lifecycle in read-only mode.
if [ -n "$SLICE_ID" ]; then
  LIFECYCLE_JSON="$REPO_PATH/.gsd/tasks/$SLICE_ID/lifecycle.json"
  if [ ! -f "$LIFECYCLE_JSON" ]; then
    add_finding block "missing lifecycle evidence binder: .gsd/tasks/$SLICE_ID/lifecycle.json"
  elif [ ! -x "$LIFECYCLE_SCRIPT" ]; then
    add_finding block "missing executable task-lifecycle.sh at $LIFECYCLE_SCRIPT"
  else
    set +e
    LIFECYCLE_OUTPUT=$("$LIFECYCLE_SCRIPT" --workspace "$REPO_PATH" --slice-id "$SLICE_ID" --json --check --read-only 2>/tmp/reality-check-lifecycle.err)
    LIFECYCLE_EXIT=$?
    set -e
    if [ "$LIFECYCLE_EXIT" -ne 0 ]; then
      if echo "$LIFECYCLE_OUTPUT" | jq -e . >/dev/null 2>&1; then
        while IFS= read -r blocker; do
          [ -n "$blocker" ] && add_finding block "lifecycle blocker: $blocker"
        done < <(echo "$LIFECYCLE_OUTPUT" | jq -r '.blockers[]?')
      else
        ERR_TAIL=$(tail -5 /tmp/reality-check-lifecycle.err 2>/dev/null | tr '\n' ' ' | head -c 300)
        add_finding block "lifecycle check failed rc=$LIFECYCLE_EXIT ${ERR_TAIL}"
      fi
    fi
  fi
fi

# Gold-path content lint: kill_criteria must include at least one user-
# observable success criterion, not just "tests pass". A criterion is
# user-observable when it references behavior, output, UI, response, error,
# user, latency, ratio, percent, or a specific value. Pure "tests pass" /
# "build green" / "lint clean" entries are infrastructure, not gold path.
if [ "$KILL_COUNT" -ge 1 ]; then
  # grep returns 1 with no matches — pipe with pipefail would fail the
  # command-substitution and trip set -e. `|| true` keeps the assignment safe.
  USER_OBS=$( { echo "$PLAN" | jq -r '.kill_criteria[]' 2>/dev/null \
    | grep -ciE 'behav|render|displ|respon|outp|user|error|fail|latenc|second|ms\b|percent|%|ratio|return|status|404|500|click|submit|load|visible|hidden|navigate' \
    || true; } )
  USER_OBS=$(printf '%s' "$USER_OBS" | tr -d ' ')
  if [ "${USER_OBS:-0}" -lt 1 ]; then
    add_finding block "kill_criteria has $KILL_COUNT entries but none reference user-observable behavior (e.g. response, render, error, latency). 'tests pass' is infrastructure, not gold path."
  fi
fi

# Tests
if [ -n "$TEST_CMD" ]; then
  if echo "$TEST_CMD" | grep -Eq '(^|[[:space:]/])(reality-check\.sh|promote\.sh)([[:space:]]|$)'; then
    add_finding block "test_command must not invoke reality-check.sh or promote.sh; that creates recursive promotion"
  elif [ -d "$REPO_PATH" ]; then
    if ( cd "$REPO_PATH" && eval "$TEST_CMD" >/tmp/reality-check-test.log 2>&1 ); then
      :
    else
      RC=$?
      TAIL=$(tail -20 /tmp/reality-check-test.log 2>/dev/null | tr '\n' ' ' | head -c 500)
      add_finding block "test_command failed (rc=$RC): $TEST_CMD — last output: $TAIL"
    fi
  else
    add_finding needs_info "test_command set but --repo-path '$REPO_PATH' is not a dir"
  fi
fi

# Secret scan on diff
if [ -n "$BASE_REF" ] && [ -n "$HEAD_REF" ] && [ -d "$REPO_PATH/.git" ]; then
  DIFF=$(git -C "$REPO_PATH" diff "$BASE_REF...$HEAD_REF" 2>/dev/null || true)
  while IFS=: read -r kind pattern; do
    [ -z "$kind" ] && continue
    if echo "$DIFF" | grep -E "$pattern" >/dev/null 2>&1; then
      add_finding block "diff contains apparent $kind secret (regex: $pattern)"
    fi
  done <<EOF
github_pat:ghp_[A-Za-z0-9]{36}
github_oauth:gho_[A-Za-z0-9]{36}
aws_access_key:AKIA[0-9A-Z]{16}
slack_token:xox[bpr]-[A-Za-z0-9-]{20,}
pinecone_key:pcsk_[A-Za-z0-9_-]{40,}
openai_anthropic_key:sk-[A-Za-z0-9_-]{20,}
EOF
fi

# ---------- 3. Emit verdict ----------
FINDINGS_JSON=$(printf '%s\n' "${findings[@]:-}" | jq -s '.' 2>/dev/null || echo '[]')
jq -n \
  --arg verdict "$verdict" \
  --arg slice_id "$SLICE_ID" \
  --argjson findings "$FINDINGS_JSON" \
  '{verdict:$verdict, slice_id:$slice_id, findings:$findings}'

case "$verdict" in
  PASS) exit 0 ;;
  NEEDS_INFO) exit 1 ;;
  BLOCK) exit 2 ;;
esac
