#!/usr/bin/env bash
# audit-skill.sh — structural audit of a framework skill.
#
# Checks:
#   1. Frontmatter exists with required keys (name, description, status)
#   2. SKILL.md sections are present (When to use, When NOT to use, Recipe)
#   3. status is one of: working | draft | stub
#   4. description is non-trivial (>=30 chars, ideally has "Use when")
#   5. File is under 500 lines (Anthropic guidance)
#   6. Any referenced agent / script / hook exists
#
# Usage:
#   audit-skill.sh <skill-name>           # by slug
#   audit-skill.sh --all                  # audit every skill
#   audit-skill.sh --json <skill-name>    # machine-readable
#
# Exit codes:
#   0 — all audits pass
#   1 — some warnings
#   2 — at least one critical violation

set -euo pipefail

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"
SKILLS_DIR="$FRAMEWORK_DIR/skills"
MODE="single"
TARGET=""
FORMAT="text"

while [ $# -gt 0 ]; do
  case "$1" in
    --all) MODE="all"; shift ;;
    --json) FORMAT="json"; shift ;;
    -h|--help) sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "audit-skill: unknown flag $1" >&2; exit 64 ;;
    *) TARGET="$1"; shift ;;
  esac
done

audit_one() {
  local skill="$1"
  local skill_file="$SKILLS_DIR/$skill/SKILL.md"
  local result_state="PASS"
  local notes=()

  if [ ! -f "$skill_file" ]; then
    echo "$skill|MISSING|SKILL.md not found at $skill_file"
    return
  fi

  # Extract frontmatter
  local frontmatter
  frontmatter=$(awk '/^---$/{c++; next} c==1{print} c>=2{exit}' "$skill_file")

  local name desc status
  name=$(echo "$frontmatter" | awk '/^name:/{sub(/^name:[[:space:]]*/, ""); print; exit}')
  desc=$(echo "$frontmatter" | awk '/^description:/{sub(/^description:[[:space:]]*/, ""); print; exit}')
  status=$(echo "$frontmatter" | awk '/^status:/{sub(/^status:[[:space:]]*/, ""); print; exit}')

  # Check 1: frontmatter keys
  [ -z "$name" ] && { notes+=("missing 'name' field"); result_state="FAIL"; }
  [ -z "$desc" ] && { notes+=("missing 'description' field"); result_state="FAIL"; }
  [ -z "$status" ] && { notes+=("missing 'status' field"); result_state="FAIL"; }

  # Check 2: name matches dir
  if [ -n "$name" ] && [ "$name" != "$skill" ]; then
    notes+=("name '$name' != dir '$skill'")
    result_state="FAIL"
  fi

  # Check 3: status value
  case "$status" in
    working|draft|stub) ;;
    "") ;;
    *) notes+=("status '$status' must be working|draft|stub"); result_state="FAIL" ;;
  esac

  # Check 4: description quality
  if [ -n "$desc" ]; then
    desc_len=${#desc}
    if [ "$desc_len" -lt 30 ]; then
      notes+=("description too short ($desc_len chars, want >=30)")
      [ "$result_state" = "PASS" ] && result_state="WARN"
    fi
    # Trigger phrasing: any "use X" pattern where X is when/for/after/before/at/to/as/during/on
    # OR explicit "trigger" words: triggers/activates/dispatches
    if ! echo "$desc" | grep -qiE "\buse\b.{0,30}\b(when|for|after|before|at|to|as|during|on|in|with)\b|\b(trigger|activate|dispatch|invoke|wraps)\b"; then
      notes+=("description lacks trigger phrasing (e.g. 'Use when X', 'Use to Y')")
      [ "$result_state" = "PASS" ] && result_state="WARN"
    fi
  fi

  # Check 5: required sections
  for section in "When to use" "When NOT to use" "Recipe"; do
    if ! grep -qiE "^#{1,3} $section" "$skill_file"; then
      notes+=("missing section '$section'")
      [ "$result_state" = "PASS" ] && result_state="WARN"
    fi
  done

  # Check 6: file length
  local line_count
  line_count=$(wc -l < "$skill_file" | tr -d ' ')
  if [ "$line_count" -gt 500 ]; then
    notes+=("file is $line_count lines (>500 — consider splitting)")
    [ "$result_state" = "PASS" ] && result_state="WARN"
  fi

  # Check 7: agent / script references actually exist
  # Look for .framework/agents/<name>/AGENT.md or .framework/scripts/<name>.sh ;
  # also full-path router subfile refs to ANY skill (e.g. a skill citing another
  # skill's references/<file> by full path — HB10).
  for ref in $(grep -oE "\.framework/agents/[a-z0-9-]+/AGENT\.md|\.framework/scripts/[a-z0-9_-]+\.sh|\.framework/hooks/[a-z0-9-]+\.sh|\.framework/skills/[a-z0-9-]+/(references|workflows|templates)/[A-Za-z0-9._-]+" "$skill_file" 2>/dev/null | sort -u); do
    if [ ! -f "$FRAMEWORK_DIR/${ref#.framework/}" ]; then
      notes+=("references missing file: $ref")
      result_state="FAIL"
    fi
  done

  # Check 7b (HB10 router pattern): if a skill OPTS INTO a router subdir
  # (references/ | workflows/ | templates/ exists in its dir), every *bare*
  # reference to that subdir must resolve there. Single-file skills have no such
  # subdir, so a bare top-level ref like `templates/slice-plan.md` is NOT checked
  # — that prevents false positives on the ~40 single-file skills. A bare token
  # preceded by `/` (e.g. `../other/references/x`) is a cross-skill ref, excluded.
  for routerdir in references workflows templates; do
    [ -d "$SKILLS_DIR/$skill/$routerdir" ] || continue
    for sub in $(grep -oE "(^|[^/A-Za-z0-9])$routerdir/[A-Za-z0-9._-]+" "$skill_file" 2>/dev/null \
                 | grep -oE "$routerdir/[A-Za-z0-9._-]+" | sort -u); do
      if [ ! -e "$SKILLS_DIR/$skill/$sub" ]; then
        notes+=("router subfile missing: $sub")
        result_state="FAIL"
      fi
    done
  done

  local notes_joined="${notes[*]:-OK}"
  echo "$skill|$result_state|$status|$notes_joined"
}

if [ "$MODE" = "all" ]; then
  RESULTS=()
  for d in "$SKILLS_DIR"/*/; do
    [ -d "$d" ] || continue
    skill=$(basename "$d")
    RESULTS+=("$(audit_one "$skill")")
  done

  if [ "$FORMAT" = "json" ]; then
    printf '['
    FIRST=1
    for r in "${RESULTS[@]}"; do
      IFS='|' read -r name state status notes <<< "$r"
      notes_esc=$(printf '%s' "$notes" | sed 's/"/\\"/g')
      [ $FIRST -eq 0 ] && printf ','
      FIRST=0
      printf '{"skill":"%s","verdict":"%s","status":"%s","notes":"%s"}' "$name" "$state" "$status" "$notes_esc"
    done
    printf ']\n'
  else
    printf '%-22s %-8s %-10s %s\n' "SKILL" "VERDICT" "STATUS" "NOTES"
    echo "---------------------- -------- ---------- -----------------------------------"
    PASS=0; WARN=0; FAIL=0
    for r in "${RESULTS[@]}"; do
      IFS='|' read -r name state status notes <<< "$r"
      printf '%-22s %-8s %-10s %s\n' "$name" "$state" "$status" "$notes"
      case "$state" in PASS) PASS=$((PASS+1)) ;; WARN) WARN=$((WARN+1)) ;; FAIL) FAIL=$((FAIL+1)) ;; esac
    done
    echo ""
    echo "Summary: $PASS PASS, $WARN WARN, $FAIL FAIL"
  fi

  # Exit code reflects worst result
  for r in "${RESULTS[@]}"; do
    case "$r" in *FAIL*) exit 2 ;; esac
  done
  for r in "${RESULTS[@]}"; do
    case "$r" in *WARN*) exit 1 ;; esac
  done
  exit 0
else
  [ -z "$TARGET" ] && { echo "audit-skill: missing skill name (or use --all)" >&2; exit 64; }
  RESULT=$(audit_one "$TARGET")
  IFS='|' read -r name state status notes <<< "$RESULT"

  if [ "$FORMAT" = "json" ]; then
    notes_esc=$(printf '%s' "$notes" | sed 's/"/\\"/g')
    printf '{"skill":"%s","verdict":"%s","status":"%s","notes":"%s"}\n' "$name" "$state" "$status" "$notes_esc"
  else
    echo "audit-skill: $TARGET"
    echo "  verdict: $state"
    echo "  status:  $status"
    echo "  notes:   $notes"
  fi

  case "$state" in
    PASS) exit 0 ;;
    WARN) exit 1 ;;
    FAIL|MISSING) exit 2 ;;
  esac
fi
