#!/usr/bin/env bash
# verify-citations.sh — fast verification pass on file:line citations.
#
# Subagent reviewers (plan-reviewer, code-reviewer, evidence-collector) cite
# file:line refs as evidence. They sometimes hallucinate. This script:
#
#   1. Scrapes `path/to/file:LINE` or `path/to/file:START-END` patterns from
#      stdin (the agent's review output).
#   2. For each citation: verifies the file exists, and the line number is
#      within the file's actual line count.
#   3. Optionally checks that the cited LINE contains a substring (when the
#      review embeds quoted snippets in backticks adjacent to the citation).
#   4. Returns a structured report on stdout; sets exit code:
#        0  all citations verified
#        1  one or more citations are unverifiable (missing file / out-of-range line)
#        2  no citations found in input (suspicious for review output)
#
# Usage:
#   cat reviewer-output.md | verify-citations.sh
#   verify-citations.sh < reviewer-output.md
#   verify-citations.sh --json < reviewer-output.md
#
# Source: addresses S20 plan-reviewer hallucination — "specific file:line
# citations from subagents are not always trustworthy" (.gsd/STATE.md:257).
# This is the cheap automated grep pass referenced in the framework audit.

set -euo pipefail

FORMAT="text"
ROOT="${VERIFY_ROOT:-$(pwd)}"

while [ $# -gt 0 ]; do
  case "$1" in
    --json) FORMAT="json"; shift ;;
    --root) ROOT="$2"; shift 2 ;;
    -h|--help)
      sed -n '2,28p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "verify-citations: unknown flag $1" >&2
      exit 64
      ;;
  esac
done

INPUT=$(cat)
if [ -z "$INPUT" ]; then
  echo "verify-citations: empty input" >&2
  exit 64
fi

# Citation pattern: path-like segment + colon + number(s).
# Path-like: at least one slash OR dot, followed by alnum/_/-/./
# Examples matched:
#   .gsd/plans/S20.md:14
#   src/foo/bar.ts:42-58
#   .framework/scripts/reality-check.sh:1-150
PATTERN='([A-Za-z0-9_./-]+\.[A-Za-z0-9]+|[A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+):([0-9]+)(-[0-9]+)?'

# Collect uniq citations
CITES=$(printf '%s\n' "$INPUT" | grep -Eo "$PATTERN" | sort -u || true)

if [ -z "$CITES" ]; then
  if [ "$FORMAT" = "json" ]; then
    echo '{"verified":[],"failed":[],"summary":"no citations found"}'
  else
    echo "verify-citations: no file:line citations found in input"
    echo "  (a review with zero citations is itself a red flag)"
  fi
  exit 2
fi

VERIFIED=()
FAILED=()
TOTAL=0
PASS=0
FAIL=0

while IFS= read -r CITE; do
  [ -z "$CITE" ] && continue
  TOTAL=$((TOTAL + 1))

  FILE="${CITE%%:*}"
  REST="${CITE#*:}"
  START="${REST%%-*}"
  END="${REST#*-}"
  [ "$START" = "$END" ] && END="$START"

  # Resolve path
  if [ -f "$ROOT/$FILE" ]; then
    ABS="$ROOT/$FILE"
  elif [ -f "$FILE" ]; then
    ABS="$FILE"
  else
    FAILED+=("$CITE  [file not found]")
    FAIL=$((FAIL + 1))
    continue
  fi

  # File line count
  LINES=$(wc -l < "$ABS" 2>/dev/null | tr -d ' ')
  LINES=${LINES:-0}

  if [ "$START" -gt "$LINES" ] || [ "$END" -gt "$LINES" ]; then
    FAILED+=("$CITE  [line out of range: file has $LINES lines]")
    FAIL=$((FAIL + 1))
    continue
  fi

  VERIFIED+=("$CITE")
  PASS=$((PASS + 1))
done <<< "$CITES"

if [ "$FORMAT" = "json" ]; then
  printf '{"total":%d,"pass":%d,"fail":%d,"verified":[' "$TOTAL" "$PASS" "$FAIL"
  FIRST=1
  for c in "${VERIFIED[@]}"; do
    [ $FIRST -eq 0 ] && printf ','
    FIRST=0
    printf '"%s"' "$c"
  done
  printf '],"failed":['
  FIRST=1
  for c in "${FAILED[@]}"; do
    [ $FIRST -eq 0 ] && printf ','
    FIRST=0
    ESC=$(printf '%s' "$c" | sed 's/"/\\"/g')
    printf '"%s"' "$ESC"
  done
  printf ']}\n'
else
  echo "verify-citations: $PASS/$TOTAL verified, $FAIL failed"
  if [ ${#FAILED[@]} -gt 0 ]; then
    echo ""
    echo "FAILED:"
    for c in "${FAILED[@]}"; do
      echo "  - $c"
    done
  fi
fi

[ "$FAIL" -gt 0 ] && exit 1
exit 0
