#!/usr/bin/env bash
# confidence-budget.sh — drop unverifiable findings from subagent output.
#
# Subagent reviewers can produce findings without grounding. Policy:
#   - A finding cited with a real file:line is HIGH confidence.
#   - A finding cited with a file:line that doesn't resolve is LOW confidence.
#   - A finding with no citation at all is LOW confidence.
#   - If ≥2/3 of a reviewer's findings are LOW, the whole verdict is flagged
#     low-confidence — the user should re-run, not act on the report.
#
# Input on stdin: the reviewer's full Markdown output.
# Output: same Markdown, with low-confidence findings prefixed by
#         `⚠ LOW-CONFIDENCE (no citation):` and a trailer section listing
#         the confidence ratio.
# Exit codes:
#   0 = high confidence (>=2/3 findings have verifiable citations)
#   1 = low confidence (<2/3) — caller should not act on this report as-is
#   2 = no findings detected — output is not a structured review
#
# Pairs with verify-citations.sh: that checks citations resolve; this counts
# them. Together they form the confidence-budget gate.

set -euo pipefail

ROOT="${VERIFY_ROOT:-$(pwd)}"
FORMAT="text"

while [ $# -gt 0 ]; do
  case "$1" in
    --root) ROOT="$2"; shift 2 ;;
    --json) FORMAT="json"; shift ;;
    -h|--help)
      sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "confidence-budget: unknown flag $1" >&2
      exit 64
      ;;
  esac
done

INPUT=$(cat)
[ -z "$INPUT" ] && { echo "confidence-budget: empty input" >&2; exit 64; }

# Detect findings. Reviewers emit findings as numbered list items under
# headings like "### Risks", "### Findings", "## Critical", "## High". Look
# for lines that start with `N.` or `- **` (bold finding titles).
FINDINGS_RAW=$(printf '%s\n' "$INPUT" \
  | awk '
    /^#{2,4}[[:space:]]+(Risks|Findings|Critical|High|Medium|Low|Issues)/ { in_section=1; next }
    /^#{2,4}[[:space:]]/ && in_section { in_section=0 }
    in_section && /^[0-9]+\./ { print; next }
    in_section && /^-[[:space:]]+\*\*/ { print; next }
  ' || true)

TOTAL=$(printf '%s' "$FINDINGS_RAW" | grep -c . || true)
TOTAL=${TOTAL:-0}

if [ "$TOTAL" -eq 0 ]; then
  if [ "$FORMAT" = "json" ]; then
    echo '{"verdict":"no-findings","total":0,"high":0,"low":0}'
  else
    echo "confidence-budget: no structured findings detected in input"
  fi
  exit 2
fi

CITATION_PATTERN='([A-Za-z0-9_./-]+\.[A-Za-z0-9]+|[A-Za-z0-9_.-]+/[A-Za-z0-9_./-]+):([0-9]+)(-[0-9]+)?'

HIGH=0
LOW=0
ANNOTATED=$(printf '%s\n' "$FINDINGS_RAW" | while IFS= read -r LINE; do
  [ -z "$LINE" ] && continue
  CITE=$(printf '%s' "$LINE" | grep -Eo "$CITATION_PATTERN" | head -1 || true)
  if [ -z "$CITE" ]; then
    printf '⚠ LOW-CONFIDENCE (no citation): %s\n' "$LINE"
    continue
  fi
  FILE="${CITE%%:*}"
  REST="${CITE#*:}"
  START="${REST%%-*}"
  if [ -f "$ROOT/$FILE" ] || [ -f "$FILE" ]; then
    PATH_OK="$ROOT/$FILE"
    [ ! -f "$PATH_OK" ] && PATH_OK="$FILE"
    LINES=$(wc -l < "$PATH_OK" 2>/dev/null | tr -d ' ')
    LINES=${LINES:-0}
    if [ "$START" -le "$LINES" ]; then
      printf '%s\n' "$LINE"
    else
      printf '⚠ LOW-CONFIDENCE (line %s out of range, file has %s): %s\n' "$START" "$LINES" "$LINE"
    fi
  else
    printf '⚠ LOW-CONFIDENCE (file %s not found): %s\n' "$FILE" "$LINE"
  fi
done)

HIGH=$(printf '%s\n' "$ANNOTATED" | grep -cv '^⚠ LOW-CONFIDENCE' || true)
LOW=$(printf '%s\n' "$ANNOTATED" | grep -c '^⚠ LOW-CONFIDENCE' || true)
HIGH=${HIGH:-0}; LOW=${LOW:-0}

# Threshold: 2/3 of findings must be high-confidence
THRESHOLD=$(( (TOTAL * 2 + 2) / 3 ))   # ceil(TOTAL * 2/3)
VERDICT="high-confidence"
EXIT_CODE=0
if [ "$HIGH" -lt "$THRESHOLD" ]; then
  VERDICT="low-confidence"
  EXIT_CODE=1
fi

if [ "$FORMAT" = "json" ]; then
  printf '{"verdict":"%s","total":%d,"high":%d,"low":%d,"threshold":%d}\n' \
    "$VERDICT" "$TOTAL" "$HIGH" "$LOW" "$THRESHOLD"
else
  echo "$INPUT"
  echo ""
  echo "---"
  echo "## Confidence budget"
  echo ""
  echo "- Total findings: $TOTAL"
  echo "- High-confidence (verified citation): $HIGH"
  echo "- Low-confidence (no/bad citation): $LOW"
  echo "- Threshold for high-confidence verdict: ≥$THRESHOLD"
  echo "- Verdict: **$VERDICT**"
  if [ "$VERDICT" = "low-confidence" ]; then
    echo ""
    echo "Action: do NOT act on this review as-is. Either re-dispatch the reviewer asking for explicit file:line evidence on every finding, or manually verify each LOW-CONFIDENCE item."
    echo ""
    echo "Annotated findings:"
    echo ""
    printf '%s\n' "$ANNOTATED"
  fi
fi

exit "$EXIT_CODE"
