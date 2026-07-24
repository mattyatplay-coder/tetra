#!/usr/bin/env bash
# Open-work radar — surfaces unfinished slices, stale state, and abandoned
# worktrees at session start so work is resumed or parked, never forgotten.
# Read-only. Fast (<2s). Wired as a SessionStart hook and `./ff5 radar`.
set -uo pipefail

FF5_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORKSPACE="${AGENTOS_WORKSPACE:-/Users/you/agentos}"
DEV_REPO="$WORKSPACE/agentos-development"
NOW=$(date +%s)
LIMIT="${1:-8}"

command -v jq >/dev/null 2>&1 || { echo "open-work-radar: jq required" >&2; exit 0; }

age_days() { # mtime epoch -> integer days ago
  echo $(( (NOW - $1) / 86400 ))
}

rows=""
parked=0
shipped7=0
shipped30=0
scan_tasks() { # $1 = .gsd dir, $2 = label
  local gsd="$1" label="$2" lc slice mt total done stat age
  [ -d "$gsd/tasks" ] || return 0
  for lc in "$gsd"/tasks/*/lifecycle.json; do
    [ -f "$lc" ] || continue
    slice=$(basename "$(dirname "$lc")")
    if jq -e '.parked' "$lc" >/dev/null 2>&1; then parked=$((parked+1)); continue; fi
    read -r total done <<<"$(jq -r '[.stages|to_entries[]] | "\(length) \([.[]|select(.value.status=="complete" or .value.status=="skipped")]|length)"' "$lc" 2>/dev/null)"
    [ -n "${total:-}" ] || continue
    mt=$(stat -f %m "$lc" 2>/dev/null || stat -c %Y "$lc" 2>/dev/null || echo "$NOW")
    if [ "$total" = "$done" ]; then
      # ponytail: mtime of the last stage mark stands in for ship date
      age=$(age_days "$mt")
      [ "$age" -le 7 ] && shipped7=$((shipped7+1))
      [ "$age" -le 30 ] && shipped30=$((shipped30+1))
      continue
    fi
    rows="$rows$mt|$label|$slice|$done/$total stages|$(age_days "$mt")d ago\n"
  done
}

scan_tasks "$FF5_ROOT/.gsd" "ff5"
[ "$(cd "$WORKSPACE" 2>/dev/null && pwd)" != "$FF5_ROOT" ] && scan_tasks "$WORKSPACE/.gsd" "agentos"

open_count=$(printf '%b' "$rows" | grep -c . || true)

echo "OPEN-WORK RADAR ($(date +%F))"
echo "SHIP-RATE: $shipped7 slice(s) shipped in the last 7d, $shipped30 in the last 30d. Cadence is a number, not a feeling."
echo "Unfinished slices: $open_count open, $parked parked. Most recent first (top $LIMIT):"
printf '%b' "$rows" | sort -t'|' -k1 -rn | head -"$LIMIT" | while IFS='|' read -r _ label slice prog age; do
  printf '  - [%s] %-42s %-14s last touched %s\n' "$label" "$slice" "$prog" "$age"
done

# STATE.md staleness
for st in "$WORKSPACE/.gsd/STATE.md" "$FF5_ROOT/.gsd/STATE.md"; do
  if [ -f "$st" ]; then
    mt=$(stat -f %m "$st" 2>/dev/null || stat -c %Y "$st" 2>/dev/null || echo "$NOW")
    a=$(age_days "$mt")
    act=$(grep -m1 -E "^active_slice:|active_slice" "$st" 2>/dev/null | sed 's/^[^:]*: *//' | head -c 60)
    [ "$a" -gt 7 ] && echo "STALE: $st last updated ${a}d ago (active_slice: ${act:-?})"
  fi
done

# Worktrees: dangling + dirty
if [ -d "$DEV_REPO/.git" ] || [ -f "$DEV_REPO/.git" ]; then
  git -C "$DEV_REPO" worktree list --porcelain 2>/dev/null | awk '/^worktree /{print $2}' | while read -r wt; do
    if [ ! -d "$wt" ]; then
      echo "WORKTREE DANGLING: $wt (folder gone; 'git worktree prune' candidate — ask CEO first)"
    elif [ -n "$(git -C "$wt" status --porcelain 2>/dev/null | head -1)" ]; then
      n=$(git -C "$wt" status --porcelain 2>/dev/null | wc -l | tr -d ' ')
      echo "WORKTREE DIRTY: $wt ($n uncommitted paths)"
    fi
  done
fi

# Breakroom wall: unresolved risk notes travel between sessions
for wall in "$WORKSPACE/WALL.md" "$FF5_ROOT/WALL.md"; do
  if [ -f "$wall" ]; then
    open_notes=$(grep -c '^- \[ \]' "$wall" 2>/dev/null)
    if [ "${open_notes:-0}" -gt 0 ]; then
      echo "BREAKROOM WALL ($wall): $open_notes open note(s):"
      grep '^- \[ \]' "$wall" | head -6 | sed 's/^- \[ \]/  - /'
    fi
  fi
done

echo "ACTION: ask the CEO whether to resume one of these or park it (./ff5 park <slice-id> --reason '...'). Do not silently start new work while these sit open. Address or acknowledge open wall notes before merging related work."
exit 0
