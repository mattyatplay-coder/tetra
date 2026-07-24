#!/usr/bin/env bash
# worktree-setup.sh — Pillar 9. Populate a new git worktree with the
# untracked-but-essential files listed in <source>/.worktreeinclude
# (envs, local-services dirs, etc).
#
# Manual invoke, NOT a Claude Code hook — git worktree has no Claude Code
# event. Run after `git worktree add`.
#
# Usage:
#   worktree-setup.sh --source <main-checkout> --target <new-worktree> [--dry-run]
#
# Reads <source>/.worktreeinclude (gitignore-ish, but only simple paths/globs).
# Copies each matching path from source → target preserving relative layout.
# Skips entries that don't exist at source.
set -euo pipefail

SOURCE=""
TARGET=""
DRY_RUN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --source)  SOURCE="$2"; shift 2 ;;
    --target)  TARGET="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done

[ -z "$SOURCE" ] && { echo "ERROR: --source required" >&2; exit 1; }
[ -z "$TARGET" ] && { echo "ERROR: --target required" >&2; exit 1; }
[ -d "$SOURCE" ] || { echo "ERROR: source not a directory: $SOURCE" >&2; exit 1; }
[ -d "$TARGET" ] || { echo "ERROR: target not a directory: $TARGET" >&2; exit 1; }

SOURCE_REAL=$(cd "$SOURCE" && pwd -P)
TARGET_REAL=$(cd "$TARGET" && pwd -P)

[ "$SOURCE_REAL" = "$TARGET_REAL" ] && { echo "ERROR: source and target are the same" >&2; exit 1; }

INCLUDE_FILE="$SOURCE_REAL/.worktreeinclude"
[ -f "$INCLUDE_FILE" ] || { echo "no .worktreeinclude at $INCLUDE_FILE — nothing to do" >&2; exit 0; }

COPIED=0
SKIPPED=0
MISSING=0

while IFS= read -r line || [ -n "$line" ]; do
  # Strip comments and blanks
  pattern="${line%%#*}"
  pattern="${pattern#"${pattern%%[![:space:]]*}"}"
  pattern="${pattern%"${pattern##*[![:space:]]}"}"
  [ -z "$pattern" ] && continue

  # Glob from source; expand each match
  found_any=0
  while IFS= read -r match; do
    [ -z "$match" ] && continue
    [ -e "$match" ] || continue
    found_any=1
    rel="${match#$SOURCE_REAL/}"
    dest="$TARGET_REAL/$rel"

    if [ "$DRY_RUN" -eq 1 ]; then
      echo "[dry-run] $rel"
      COPIED=$((COPIED+1))
      continue
    fi

    # Skip if destination already exists (don't clobber)
    if [ -e "$dest" ]; then
      echo "[skip]    $rel (exists at target)"
      SKIPPED=$((SKIPPED+1))
      continue
    fi

    mkdir -p "$(dirname "$dest")"
    if [ -d "$match" ]; then
      cp -R "$match" "$dest"
    else
      cp "$match" "$dest"
    fi
    echo "[copy]    $rel"
    COPIED=$((COPIED+1))
  done < <(cd "$SOURCE_REAL" && eval "ls -d $pattern 2>/dev/null" | sed "s|^|$SOURCE_REAL/|")

  if [ "$found_any" -eq 0 ]; then
    echo "[missing] $pattern (no matches at source)"
    MISSING=$((MISSING+1))
  fi
done < "$INCLUDE_FILE"

echo ""
echo "summary: $COPIED copied, $SKIPPED skipped (already at target), $MISSING patterns with no source matches"
