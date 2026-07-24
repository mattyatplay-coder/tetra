#!/usr/bin/env bash
# install.sh — install the AgentOS framework into a target repo.
#
# Usage:  install.sh <target-repo-path> <role>
#         role: development | production
#
# What it does:
#   1. Verifies target dir exists and the role is recognized.
#   2. Creates target/.claude/ if missing.
#   3. Symlinks .claude/{agents,skills,commands,hooks,rules} -> .framework/...
#   4. Copies the role's CLAUDE.md template into target/CLAUDE.md (skips if file
#      already exists; pass --force to overwrite).
#   5. Symlinks per-area rules into target/{frontend,backend,gpu-worker}/CLAUDE.md
#      ONLY if those subdirs already exist.
#   6. Copies .worktreeinclude template if missing.
#   7. Writes target/.claude/settings.json with hook wiring (idempotent merge: if
#      settings.json exists, prints a diff and asks the user to merge by hand).
#   8. Prints a summary of what was installed and what was skipped.
#
# Idempotent. Safe to re-run.
set -euo pipefail

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"
FORCE=0

usage() {
  echo "usage: install.sh <target-repo-path> <role: development|production> [--force]"
  exit 1
}

[ $# -lt 2 ] && usage
TARGET="$1"
ROLE="$2"
shift 2
while [ $# -gt 0 ]; do
  case "$1" in
    --force) FORCE=1 ;;
    *) usage ;;
  esac
  shift
done

[ -d "$TARGET" ] || { echo "ERROR: target $TARGET is not a directory"; exit 1; }
case "$ROLE" in
  development|production) ;;
  *) echo "ERROR: role must be 'development' or 'production'"; exit 1 ;;
esac

TARGET_REAL=$(cd "$TARGET" && pwd -P)
echo "[install] target:    $TARGET_REAL"
echo "[install] role:      $ROLE"
echo "[install] framework: $FRAMEWORK_DIR"
echo ""

# Compute relative path from $TARGET_REAL/.claude to $FRAMEWORK_DIR for portable symlinks.
# Use python (always present on macOS) for relpath since bash has no builtin.
relpath() {
  python3 -c "import os,sys; print(os.path.relpath(sys.argv[1], sys.argv[2]))" "$1" "$2"
}

mkdir -p "$TARGET_REAL/.claude"
FRAMEWORK_FROM_CLAUDE=$(relpath "$FRAMEWORK_DIR" "$TARGET_REAL/.claude")

# 1. Symlink .claude/{agents,skills,commands,hooks,rules}
#
# Three cases for each target subdir:
#   (a) doesn't exist        -> create symlink
#   (b) is already a symlink -> verify points to framework, retarget if not
#   (c) is a REAL dir
#         (c1) empty         -> rmdir + symlink (no data loss)
#         (c2) non-empty     -> add granular per-entry symlinks for any
#                                framework entry the existing dir is
#                                missing; user-added entries stay put
#
# Background: during S06/S07 migration, dev had pre-existing
# .claude/skills/ with 20 user skills and an empty .claude/agents/ dir.
# Earlier install.sh just SKIP'd those (c) cases, leaving framework
# agents/skills unreachable from that repo. The S10 manual fix wired
# everything by hand; this branch makes that fix automatic for any
# future repo.
for sub in agents skills commands hooks rules; do
  LINK="$TARGET_REAL/.claude/$sub"
  TARGETPATH="$FRAMEWORK_FROM_CLAUDE/$sub"

  # (a) doesn't exist
  if [ ! -e "$LINK" ] && [ ! -L "$LINK" ]; then
    ln -s "$TARGETPATH" "$LINK"
    echo "[install] link    .claude/$sub -> $TARGETPATH"
    continue
  fi

  # (b) existing symlink
  if [ -L "$LINK" ]; then
    EXISTING=$(readlink "$LINK")
    if [ "$EXISTING" = "$TARGETPATH" ]; then
      echo "[install] keep    .claude/$sub -> $TARGETPATH"
    else
      rm "$LINK"
      ln -s "$TARGETPATH" "$LINK"
      echo "[install] retarget .claude/$sub (was -> $EXISTING, now -> $TARGETPATH)"
    fi
    continue
  fi

  # (c) real dir or file
  if [ -d "$LINK" ]; then
    # (c1) empty real dir -> convert to symlink
    if [ -z "$(ls -A "$LINK" 2>/dev/null)" ]; then
      rmdir "$LINK"
      ln -s "$TARGETPATH" "$LINK"
      echo "[install] convert .claude/$sub (empty real dir -> symlink)"
      continue
    fi
    # (c2) non-empty: add granular per-entry symlinks for missing
    # framework entries. Preserves the user's existing entries.
    if [ -d "$FRAMEWORK_DIR/$sub" ]; then
      added=0; skipped=0
      for entry in "$FRAMEWORK_DIR/$sub"/*; do
        [ -e "$entry" ] || continue
        name=$(basename "$entry")
        target="$LINK/$name"
        if [ -e "$target" ] || [ -L "$target" ]; then
          skipped=$((skipped+1))
          continue
        fi
        ENTRY_FROM_LINK=$(relpath "$entry" "$LINK")
        ln -s "$ENTRY_FROM_LINK" "$target"
        added=$((added+1))
      done
      echo "[install] graft   .claude/$sub (non-empty dir kept; $added linked, $skipped already-present)"
    else
      echo "[install] SKIP    .claude/$sub (non-empty real dir, framework has no $sub/ to graft)"
    fi
    continue
  fi

  # (c-other) real file (unexpected) — refuse to clobber
  echo "[install] SKIP    .claude/$sub (exists as non-symlink non-dir, refusing to clobber)"
done

# 2. CLAUDE.md (root)
ROOT_CLAUDE="$TARGET_REAL/CLAUDE.md"
TEMPLATE="$FRAMEWORK_DIR/templates/CLAUDE.${ROLE}.md"
[ -f "$TEMPLATE" ] || { echo "ERROR: missing template $TEMPLATE"; exit 1; }
if [ -f "$ROOT_CLAUDE" ] && [ "$FORCE" -ne 1 ]; then
  echo "[install] SKIP   CLAUDE.md (exists; pass --force to overwrite)"
else
  cp "$TEMPLATE" "$ROOT_CLAUDE"
  echo "[install] write  CLAUDE.md (from CLAUDE.${ROLE}.md)"
fi

# 3. Per-area nested CLAUDE.md (only if subdir exists)
for area in frontend backend gpu-worker; do
  SUBDIR="$TARGET_REAL/$area"
  RULE_FILE="$FRAMEWORK_DIR/rules/${area}.md"
  [ -d "$SUBDIR" ] || { echo "[install] skip   $area/CLAUDE.md (no $area/ in target)"; continue; }
  [ -f "$RULE_FILE" ] || { echo "[install] skip   $area/CLAUDE.md (no rule file in framework)"; continue; }
  AREA_CLAUDE="$SUBDIR/CLAUDE.md"
  RULE_FROM_AREA=$(relpath "$RULE_FILE" "$SUBDIR")
  if [ -L "$AREA_CLAUDE" ]; then
    EXISTING=$(readlink "$AREA_CLAUDE")
    if [ "$EXISTING" = "$RULE_FROM_AREA" ]; then
      echo "[install] keep   $area/CLAUDE.md -> $RULE_FROM_AREA"
      continue
    fi
    rm "$AREA_CLAUDE"
  elif [ -e "$AREA_CLAUDE" ]; then
    echo "[install] SKIP   $area/CLAUDE.md (exists as non-symlink, refusing to clobber)"
    continue
  fi
  ln -s "$RULE_FROM_AREA" "$AREA_CLAUDE"
  echo "[install] link   $area/CLAUDE.md -> $RULE_FROM_AREA"
done

# 4. .worktreeinclude
WORKTREE="$TARGET_REAL/.worktreeinclude"
WORKTREE_TEMPLATE="$FRAMEWORK_DIR/templates/worktreeinclude.template"
if [ -f "$WORKTREE" ]; then
  echo "[install] SKIP   .worktreeinclude (exists)"
elif [ -f "$WORKTREE_TEMPLATE" ]; then
  cp "$WORKTREE_TEMPLATE" "$WORKTREE"
  echo "[install] write  .worktreeinclude"
fi

# 5. .claude/settings.json (write only if absent; otherwise print suggested merge)
SETTINGS="$TARGET_REAL/.claude/settings.json"
SETTINGS_BODY=$(cat <<JSON
{
  "\$comment": "AgentOS framework hook wiring. Subdirs are symlinks into ../.framework/.",
  "permissions": {},
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "\${CLAUDE_PROJECT_DIR}/.claude/hooks/session-start-repo-identity.sh",
            "timeout": 10
          }
        ]
      }
    ],
    "PreToolUse": [
      {
        "matcher": "Edit|Write|NotebookEdit",
        "hooks": [
          {
            "type": "command",
            "command": "\${CLAUDE_PROJECT_DIR}/.claude/hooks/pre-tool-use-cross-repo-guard.sh",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
JSON
)
if [ -f "$SETTINGS" ]; then
  echo "[install] SKIP   .claude/settings.json (exists)"
  echo "[install]   to merge hooks by hand, the framework block is:"
  echo "$SETTINGS_BODY" | sed 's/^/    /'
else
  echo "$SETTINGS_BODY" > "$SETTINGS"
  echo "[install] write  .claude/settings.json"
fi

echo ""
echo "[install] done. Open a Claude Code session in $TARGET_REAL to trigger Pillar 1 hooks."
