#!/usr/bin/env bash
# memory-search.sh — warm-layer retrieval via grep over the vault.
# Returns top-N most-relevant paths (with one-line preview) WITHOUT loading
# the full content. The caller decides which to actually Read.
#
# Usage:
#   memory-search.sh <query>                 # default top 10
#   memory-search.sh <query> --limit 5
#   memory-search.sh <query> --json          # machine-readable
#   memory-search.sh <query> --type feedback # restrict to one memory type
#
# Source: mattpocock/skills CONTEXT.md + handoff token-economy patterns,
# gsd-2's exec/digest separation. The whole point is *cheap retrieval* — no
# file loading until the agent decides which to read.
#
# Uses `grep` (always available). Falls back through to `command grep` to
# bypass any shell function wrappers.

set -euo pipefail

VAULT_ROOT="${AGENTOS_VAULT:-/Users/you/AgentOS/AgentOS-vault}"
MEMORY_ROOT="${CLAUDE_MEMORY_DIR:-/Users/you/.claude/projects/-Users-you-AgentOS/memory}"
LIMIT=10
FORMAT="text"
TYPE_FILTER=""
QUERY=""

# Always use the binary grep, not any shell-wrapped version
GREP="$(command -v grep)"
[ -z "$GREP" ] && { echo "memory-search: grep not found in PATH" >&2; exit 127; }

while [ $# -gt 0 ]; do
  case "$1" in
    --limit) LIMIT="$2"; shift 2 ;;
    --json) FORMAT="json"; shift ;;
    --type) TYPE_FILTER="$2"; shift 2 ;;
    -h|--help)
      sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    -*)
      echo "memory-search: unknown flag $1" >&2
      exit 64
      ;;
    *)
      if [ -z "$QUERY" ]; then
        QUERY="$1"
      else
        QUERY="$QUERY $1"
      fi
      shift
      ;;
  esac
done

if [ -z "$QUERY" ]; then
  echo "memory-search: missing query" >&2
  echo "usage: memory-search.sh <query> [--limit N] [--json] [--type feedback|project|gotcha|reference]" >&2
  exit 64
fi

# Build search roots
SEARCH_ROOTS=()
[ -d "$VAULT_ROOT" ]   && SEARCH_ROOTS+=("$VAULT_ROOT")
[ -d "$MEMORY_ROOT" ]  && SEARCH_ROOTS+=("$MEMORY_ROOT")

if [ ${#SEARCH_ROOTS[@]} -eq 0 ]; then
  echo "memory-search: no vault or memory dir found (looked at $VAULT_ROOT and $MEMORY_ROOT)" >&2
  exit 1
fi

# Type filter → restrict to files matching prefix
INCLUDE_PATTERN="*.md"
case "$TYPE_FILTER" in
  feedback) INCLUDE_PATTERN="feedback_*.md" ;;
  project)  INCLUDE_PATTERN="project_*.md" ;;
  gotcha)   INCLUDE_PATTERN="gotcha_*.md" ;;
  reference) INCLUDE_PATTERN="reference_*.md" ;;
  "") ;;
  *)
    echo "memory-search: unknown --type '$TYPE_FILTER' (expected feedback|project|gotcha|reference)" >&2
    exit 64
    ;;
esac

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT

# Stage 1: collect candidate paths via grep -r -l (file-with-match, recursive)
# -i ignore case, -I skip binary files, --include filters by basename pattern
# `command grep` bypasses any function wrappers, then we still pass via $GREP for safety
"$GREP" -r -l -i -I --include="$INCLUDE_PATTERN" -- "$QUERY" "${SEARCH_ROOTS[@]}" 2>/dev/null > "$TMP" || true

if [ ! -s "$TMP" ]; then
  if [ "$FORMAT" = "json" ]; then
    echo '{"query":"'"$QUERY"'","results":[],"note":"no matches"}'
  else
    echo "memory-search: no matches for \"$QUERY\""
  fi
  exit 0
fi

# Stage 2: score by relevance × confidence, then match count, then file size.
# (HB10) A memory's `confidence` (0-100, default 50) multiplies its match count,
# so a low-confidence note is down-weighted at recall and a high-confidence one
# is lifted. `source: ceo-stated` never decays; otherwise confidence decays
# ~1pt/30d from `verified_at` (gstack `learn` pattern). Files with no confidence
# field keep their prior ordering exactly (default 50 → score monotonic in count).
NOW_EPOCH="${MEMORY_SEARCH_NOW_EPOCH:-$(date +%s)}"

# Read one frontmatter field (first ---..--- block), tolerant of indentation.
fm_field() {
  awk -v f="$2" '
    /^---[[:space:]]*$/ { c++; next }
    c==1 {
      line=$0; sub(/^[[:space:]]+/, "", line)
      if (line ~ "^" f ":") { sub("^" f ":[[:space:]]*", "", line); gsub(/^["'\'']|["'\'']$/, "", line); print line; exit }
    }
    c>=2 { exit }
  ' "$1"
}
# ISO date (YYYY-MM-DD) → epoch; BSD date first, GNU date fallback, else empty.
to_epoch() { date -j -f "%Y-%m-%d" "${1:0:10}" +%s 2>/dev/null || date -d "${1:0:10}" +%s 2>/dev/null || true; }

SCORED=$(while IFS= read -r FILE; do
  COUNT=$("$GREP" -c -i -- "$QUERY" "$FILE" 2>/dev/null || echo "0")
  SIZE=$(wc -c < "$FILE" 2>/dev/null | tr -d ' ' || echo "0")
  CONF=$(fm_field "$FILE" confidence)
  # default/neutral when absent or non-numeric (integer-test avoids a bash-3.2
  # `case`-inside-$() parser bug)
  if ! [ "$CONF" -eq "$CONF" ] 2>/dev/null; then CONF=50; fi
  EFF=$CONF
  SRC=$(fm_field "$FILE" source)
  if [ "$SRC" != "ceo-stated" ]; then
    VERIFIED=$(fm_field "$FILE" verified_at)
    if [ -n "$VERIFIED" ]; then
      VEP=$(to_epoch "$VERIFIED")
      if [ -n "$VEP" ] && [ "$NOW_EPOCH" -gt "$VEP" ]; then
        EFF=$(( CONF - (NOW_EPOCH - VEP) / 86400 / 30 ))   # 1pt per 30 days
      fi
    fi
  fi
  [ "$EFF" -lt 1 ] && EFF=1                               # down-weight, never drop to 0
  SCORE=$(( COUNT * EFF ))
  printf '%s\t%s\t%s\t%s\t%s\n' "$SCORE" "$COUNT" "$EFF" "$SIZE" "$FILE"
done < "$TMP" | sort -k1,1nr -k2,2nr -k4,4n | head -n "$LIMIT")

# Stage 3: format
if [ "$FORMAT" = "json" ]; then
  printf '{"query":"%s","limit":%d,"results":[' "$QUERY" "$LIMIT"
  FIRST=1
  while IFS=$'\t' read -r SCORE COUNT EFF SIZE FILE; do
    [ -z "$FILE" ] && continue
    # First-line preview (description field for memory files, or H1)
    PREVIEW=$(awk '
      /^description:/ { sub(/^description:[[:space:]]*/, ""); gsub(/^["'\'']|["'\'']$/, ""); print; exit }
      /^# / { sub(/^# /, ""); print; exit }
    ' "$FILE" | head -1)
    PREVIEW_ESC=$(printf '%s' "$PREVIEW" | sed 's/"/\\"/g' | sed 's/\\/\\\\/g')
    FILE_ESC=$(printf '%s' "$FILE" | sed 's/"/\\"/g')
    [ $FIRST -eq 0 ] && printf ','
    FIRST=0
    printf '{"path":"%s","matches":%s,"effective_confidence":%s,"score":%s,"bytes":%s,"preview":"%s"}' "$FILE_ESC" "$COUNT" "$EFF" "$SCORE" "$SIZE" "$PREVIEW_ESC"
  done <<< "$SCORED"
  printf ']}\n'
else
  echo "memory-search: top $LIMIT for \"$QUERY\""
  echo ""
  printf '%-6s %-6s %-5s %s\n' "SCORE" "MATCH" "CONF" "PATH — preview"
  echo "------ ------ ----- -------------------------------------------------------------"
  while IFS=$'\t' read -r SCORE COUNT EFF SIZE FILE; do
    [ -z "$FILE" ] && continue
    PREVIEW=$(awk '
      /^description:/ { sub(/^description:[[:space:]]*/, ""); gsub(/^["'\'']|["'\'']$/, ""); print; exit }
      /^# / { sub(/^# /, ""); print; exit }
    ' "$FILE" | head -1 | cut -c1-72)
    REL="${FILE#$VAULT_ROOT/}"
    REL="${REL#$MEMORY_ROOT/}"
    printf '%-6s %-6s %-5s %s — %s\n' "$SCORE" "$COUNT" "$EFF" "$REL" "$PREVIEW"
  done <<< "$SCORED"
  echo ""
  echo "Next: Read the most relevant file(s) directly. memory-search never loaded content."
fi
