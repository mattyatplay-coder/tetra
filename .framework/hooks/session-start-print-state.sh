#!/usr/bin/env bash
# Pillar 3: SessionStart hook. Prints a budgeted slice of .gsd/STATE.md plus
# any in-progress slice plans into the session context.
#
# Token budget: caps at ~80 stdout lines. STATE.md "## Slices" section is
# skipped (often long, low-signal for boot context); we surface only
# "## Active milestone", "## Status", "## Next decisions", and the names of
# in-progress plan files.
#
# Reads JSON payload on stdin; ignores it (kept for future use).
# Reads $CLAUDE_PROJECT_DIR.
set -euo pipefail

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"
PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$PWD}"
PROJECT_REAL=$(cd "$PROJECT_DIR" 2>/dev/null && pwd -P) || PROJECT_REAL="$PROJECT_DIR"

# Capture stdin payload — SessionStart passes JSON with a "source" field
# ("startup" | "clear" | "resume" | "compact"). We use it to decide the cooldown.
PAYLOAD=$(cat 2>/dev/null || true)
SOURCE=$(printf '%s' "$PAYLOAD" | python3 -c 'import json,sys
try: print(json.load(sys.stdin).get("source",""))
except Exception: print("")' 2>/dev/null || true)

# Cooldown: post-COMPACTION re-fires SessionStart with source=startup, so we
# suppress repeats within a 2h window. But an intentional /clear or /resume is a
# DELIBERATE new session — always print for those. (Suppressing them was the bug
# that made the handoff invisible after a quick clear.)
STAMP_FILE="${VB_STATE_DIGEST_STAMP:-/tmp/vb-state-digest-last}"
COOLDOWN_SECONDS="${VB_STATE_DIGEST_COOLDOWN:-7200}"
NOW=$(date +%s)
SKIP_COOLDOWN=0
[ "$SOURCE" = "clear" ] && SKIP_COOLDOWN=1
[ "$SOURCE" = "resume" ] && SKIP_COOLDOWN=1
if [ "$SKIP_COOLDOWN" -eq 0 ] && [ -f "$STAMP_FILE" ]; then
  LAST=$(cat "$STAMP_FILE" 2>/dev/null || echo 0)
  if [ -n "$LAST" ] && [ "$LAST" -gt 0 ] 2>/dev/null; then
    AGE=$((NOW - LAST))
    if [ "$AGE" -lt "$COOLDOWN_SECONDS" ]; then
      exit 0
    fi
  fi
fi
echo "$NOW" >"$STAMP_FILE" 2>/dev/null || true

# Find STATE.md (per-repo first, workspace second).
STATE_FILE=""
if [ -f "$PROJECT_REAL/.gsd/STATE.md" ]; then
  STATE_FILE="$PROJECT_REAL/.gsd/STATE.md"
elif [ -f "$FRAMEWORK_DIR/../.gsd/STATE.md" ]; then
  STATE_FILE="$FRAMEWORK_DIR/../.gsd/STATE.md"
fi

if [ -z "$STATE_FILE" ]; then
  echo "[AgentOS / Pillar 3] No .gsd/STATE.md found at $PROJECT_REAL or workspace."
  exit 0
fi

echo "[AgentOS / Pillar 3] STATE digest — source: $STATE_FILE"
echo ""

# Extract a named "## Header" section: print from the header through the
# blank line before the next header. Skips empty sections quietly.
print_section() {
  local file="$1" section="$2"
  awk -v want="$section" '
    BEGIN { in_section = 0 }
    /^## / {
      if (in_section) exit
      if ($0 == "## " want) { in_section = 1; print; next }
    }
    in_section { print }
  ' "$file"
}

# High-signal section names across known STATE.md schemas:
#   - workspace schema:  "Active milestone", "Status", "Next decisions (CEO)"
#   - per-repo / Workspace GSD: "Next Action", "Blockers", "Recent Decisions",
#                                 "Milestone Registry"
SECTIONS=(
  "Active milestone"
  "Next Action"
  "Status"
  "Blockers"
  "Recent Decisions"
  "Next decisions (CEO)"
  "Milestone Registry"
)

ANY_PRINTED=0
for sec in "${SECTIONS[@]}"; do
  BODY=$(print_section "$STATE_FILE" "$sec" || true)
  if [ -n "$BODY" ]; then
    printf '%s\n' "$BODY" | head -12
    echo ""
    ANY_PRINTED=1
  fi
done

# Fallback: no recognized sections (custom STATE.md). Print first 25 lines.
if [ "$ANY_PRINTED" -eq 0 ]; then
  echo "(no known sections — first 25 lines of STATE.md)"
  head -25 "$STATE_FILE"
  echo ""
fi

# Latest handoff (Pillar 6). The /handoff + auto-stop hooks write to
# .gsd/handoffs/<ts>.md (append-only, one per session). We surface the newest one
# here — the SessionStart digest previously read ONLY STATE.md, so handoffs were
# written but never loaded into the next session. NOTE: we read the handoffs dir,
# NOT .framework/SESSION.md, because session-start-repo-identity.sh overwrites
# SESSION.md with the repo-identity card on every start (clobbering the handoff).
HOFF_DIR=""
if [ -d "$PROJECT_REAL/.gsd/handoffs" ]; then
  HOFF_DIR="$PROJECT_REAL/.gsd/handoffs"
elif [ -d "$FRAMEWORK_DIR/../.gsd/handoffs" ]; then
  HOFF_DIR="$FRAMEWORK_DIR/../.gsd/handoffs"
fi
if [ -n "$HOFF_DIR" ]; then
  LATEST_HOFF=$(ls -t "$HOFF_DIR"/*.md 2>/dev/null | head -1)
  if [ -n "${LATEST_HOFF:-}" ] && [ -f "$LATEST_HOFF" ]; then
    echo "## Latest handoff — source: $LATEST_HOFF"
    head -30 "$LATEST_HOFF"
    echo ""
  fi
fi

# In-progress slice plans (status: in-progress in frontmatter).
PLAN_DIR=""
if [ -d "$PROJECT_REAL/.gsd/plans" ]; then
  PLAN_DIR="$PROJECT_REAL/.gsd/plans"
elif [ -d "$FRAMEWORK_DIR/../.gsd/plans" ]; then
  PLAN_DIR="$FRAMEWORK_DIR/../.gsd/plans"
fi

# Tone-check: surface any user-saved tone/feedback memories at session start
# so the agent honors durable preferences from turn 0. Cheap: just file
# names + first description line, never full content.
MEMORY_ROOT="${CLAUDE_MEMORY_DIR:-$HOME/.claude/projects/-Users-you-AgentOS/memory}"
if [ -d "$MEMORY_ROOT" ]; then
  TONE_FILES=$(find "$MEMORY_ROOT" -maxdepth 2 -type f \
    \( -name 'feedback_*.md' -o -name 'tone_*.md' -o -name 'user_*.md' \) \
    2>/dev/null | head -8)
  if [ -n "$TONE_FILES" ]; then
    echo "## Tone-check (durable user preferences)"
    while IFS= read -r f; do
      [ -z "$f" ] && continue
      DESC=$(awk '/^description:/ { sub(/^description:[[:space:]]*/, ""); print; exit }' "$f" 2>/dev/null | head -1)
      [ -z "$DESC" ] && DESC=$(awk '/^# / { sub(/^# /, ""); print; exit }' "$f" 2>/dev/null | head -1)
      printf '  - %s: %s\n' "$(basename "$f" .md)" "$DESC"
    done <<< "$TONE_FILES"
    echo ""
  fi
fi

if [ -n "$PLAN_DIR" ]; then
  IN_PROGRESS=()
  PROMOTE_READY=()
  while IFS= read -r -d '' plan; do
    [ -f "$plan" ] || continue
    STATUS_LINE=$(awk '/^---[[:space:]]*$/{f=!f; if(!f)exit; next} f && /^status:/{print; exit}' "$plan" 2>/dev/null || true)
    case "$STATUS_LINE" in
      *promote-candidate*) PROMOTE_READY+=("$(basename "$plan")") ;;
      *in-progress*)       IN_PROGRESS+=("$(basename "$plan")") ;;
    esac
  done < <(find "$PLAN_DIR" -maxdepth 1 -name '*.md' -print0 2>/dev/null)

  if [ -n "${IN_PROGRESS[*]:-}" ] || [ -n "${PROMOTE_READY[*]:-}" ]; then
    echo "## Active plans ($PLAN_DIR)"
    for p in ${IN_PROGRESS[@]+"${IN_PROGRESS[@]}"};  do echo "  - $p (in-progress)"; done
    for p in ${PROMOTE_READY[@]+"${PROMOTE_READY[@]}"}; do echo "  - $p (promote-candidate)"; done
    echo ""
  fi
fi

exit 0
