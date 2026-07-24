#!/usr/bin/env bash
# test-memory-search.sh — fixture test for the HB10 confidence/decay sort.
# Proves: confidence down-weights at recall; relevance (match count) stays
# primary; age-decay lowers stale notes; source: ceo-stated is decay-exempt;
# confidence parses whether top-level or indented under metadata:.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
MS="$SCRIPT_DIR/memory-search.sh"
PASS=0; FAIL=0
ok()  { echo "  ok  : $1"; PASS=$((PASS+1)); }
bad() { echo "  FAIL: $1"; FAIL=$((FAIL+1)); }

MEM=$(mktemp -d); VAULT=$(mktemp -d)   # empty vault → only memory files match
trap 'rm -rf "$MEM" "$VAULT"' EXIT

# pinned "now" so decay is deterministic regardless of the real date
NOW=$(date -j -f "%Y-%m-%d" "2026-06-01" +%s 2>/dev/null || date -d "2026-06-01" +%s)

mk() { printf '%s\n' "$1" > "$MEM/$2"; }   # $1=full content, $2=filename
mk '---
confidence: 90
---
# A
widget' feedback_A.md
mk '---
confidence: 30
---
# B
widget' feedback_B.md
mk '---
type: project
---
# C
widget
widget' feedback_C.md                  # no confidence → default 50, but 2 matching lines
mk '---
confidence: 90
source: observed
verified_at: 2020-01-01
---
# D
widget' feedback_D.md                  # very stale observed → heavy decay
mk '---
confidence: 90
source: ceo-stated
verified_at: 2020-01-01
---
# E
widget' feedback_E.md                  # same stale date, but ceo-stated → no decay
mk '---
metadata:
  confidence: 70
---
# F
widget' feedback_F.md                  # confidence indented under metadata:

OUT=$(CLAUDE_MEMORY_DIR="$MEM" AGENTOS_VAULT="$VAULT" MEMORY_SEARCH_NOW_EPOCH="$NOW" \
      bash "$MS" widget --limit 10 2>&1)

# helper: effective-confidence (CONF column) for a file, and its rank (1-based)
conf_of() { echo "$OUT" | awk -v f="$1" '$0 ~ f {print $3; exit}'; }
rank_of() { echo "$OUT" | grep -n "$1" | head -1 | cut -d: -f1; }

# Core: low confidence is down-weighted relative to high confidence (same matches)
[ "$(rank_of feedback_A.md)" -lt "$(rank_of feedback_B.md)" ] && ok "conf90 A ranks above conf30 B (low-conf down-weighted)" || bad "A should outrank B"
# Relevance stays primary: C (2 matches × default 50 = 100) beats single-match conf90 (90)
[ "$(rank_of feedback_C.md)" -lt "$(rank_of feedback_A.md)" ] && ok "2-match C outranks 1-match conf90 A (relevance primary)" || bad "C should outrank A"
# Decay: stale observed D is heavily down-weighted vs fresh-equivalent A
[ "$(conf_of feedback_D.md)" -lt 30 ] && ok "stale observed D decayed to <30 (was 90)" || bad "D should decay below 30 (got $(conf_of feedback_D.md))"
# ceo-stated is decay-exempt despite identical stale date
[ "$(conf_of feedback_E.md)" -eq 90 ] && ok "ceo-stated E stays 90 (decay-exempt)" || bad "E should stay 90 (got $(conf_of feedback_E.md))"
[ "$(rank_of feedback_E.md)" -lt "$(rank_of feedback_D.md)" ] && ok "ceo-stated E outranks stale observed D" || bad "E should outrank D"
# indent tolerance: confidence under metadata: is read
[ "$(conf_of feedback_F.md)" -eq 70 ] && ok "indented metadata.confidence=70 parsed" || bad "F should read 70 (got $(conf_of feedback_F.md))"
# no-confidence file uses neutral default 50
[ "$(conf_of feedback_C.md)" -eq 50 ] && ok "no-confidence C defaults to 50 (backward-compatible)" || bad "C should default 50 (got $(conf_of feedback_C.md))"

echo ""
echo "memory-search test: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ] || exit 1
