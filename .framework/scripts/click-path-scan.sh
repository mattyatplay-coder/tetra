#!/usr/bin/env bash
# click-path-scan.sh — HB8 triage helper for the click-path-audit skill.
#
# Heuristic, NOT an analyzer. It flags the one statically-catchable click-path bug:
# a state setter (`setX(...)`) followed shortly by a reset (`resetY()` / `.reset()`)
# inside the same handler — the "silent reset" where the second call quietly undoes
# the first. Real Zustand vocab in this codebase: setActiveMode/setViewMode/
# setProjectMode, selectLayer/selectKeyframe/selectTrack, reset/resetGeneration/
# resetPreferences (verified against AgentOS-development frontend stores).
#
# Output (one per finding): <file>:<set_line>  set→reset within <gap> lines
#   set:   <the setter call line, trimmed>
#   reset: <the reset call line, trimmed>
# The skill's agent then VERIFIES each hit (heuristic → may have false positives).
#
# Usage:
#   click-path-scan.sh <file-or-dir> [--window N]   # default window 6 lines
# Exit: 0 = no findings; 1 = at least one finding; 2 = usage error.
set -uo pipefail

TARGET=""; WINDOW=6
while [ $# -gt 0 ]; do
  case "$1" in
    --window) WINDOW="$2"; shift 2 ;;
    -*) echo "unknown arg: $1" >&2; exit 2 ;;
    *) TARGET="$1"; shift ;;
  esac
done
[ -n "$TARGET" ] || { echo "usage: click-path-scan.sh <file-or-dir> [--window N]" >&2; exit 2; }
[ -e "$TARGET" ] || { echo "not found: $TARGET" >&2; exit 2; }

# Collect candidate files.
FILES=()
if [ -d "$TARGET" ]; then
  while IFS= read -r f; do FILES+=("$f"); done < <(find "$TARGET" -type f \( -name '*.ts' -o -name '*.tsx' -o -name '*.js' -o -name '*.jsx' \) 2>/dev/null)
else
  FILES=("$TARGET")
fi

FOUND=0

scan_file() {
  local file="$1"
  awk -v WIN="$WINDOW" -v FILE="$file" '
    # A setter call: set + UpperCase + ( ... ). Excludes setState-of-React-noise? keep simple.
    function is_set(l)   { return (l ~ /[^A-Za-z]set[A-Z][A-Za-z0-9_]*[[:space:]]*\(/ || l ~ /^set[A-Z][A-Za-z0-9_]*[[:space:]]*\(/) }
    # A reset call: resetX( ) or .reset( ) or bare reset(
    function is_reset(l){ return (l ~ /[^A-Za-z]reset[A-Z]?[A-Za-z0-9_]*[[:space:]]*\(/ || l ~ /^reset[A-Z]?[A-Za-z0-9_]*[[:space:]]*\(/ || l ~ /\.reset[[:space:]]*\(/) }
    function trim(s){ gsub(/^[[:space:]]+|[[:space:]]+$/, "", s); return s }
    {
      line=$0
      # Block/handler boundary or blank line clears any pending setter.
      if (line ~ /^[[:space:]]*}/ || line ~ /^[[:space:]]*$/) { have=0 }

      if (have && is_reset(line) && (NR - set_nr) <= WIN) {
        printf "%s:%d  set\xE2\x86\x92reset within %d line(s)\n", FILE, set_nr, (NR - set_nr)
        printf "  set:   %s\n", trim(set_txt)
        printf "  reset: %s\n", trim(line)
        found=1
        have=0
        next
      }
      if (is_set(line)) { have=1; set_nr=NR; set_txt=line }
    }
    END { exit (found?1:0) }   # exit 1 = this file has findings (linter convention)
  ' "$file"
  return $?
}

for f in "${FILES[@]}"; do
  scan_file "$f" || FOUND=1   # scan_file returns 1 when it found something
done

[ "$FOUND" -eq 1 ] && exit 1 || exit 0
