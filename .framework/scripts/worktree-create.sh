#!/usr/bin/env bash
# worktree-create.sh — Pillar 4. Create an isolated git worktree for a
# milestone or slice, provision it via worktree-setup.sh, and write
# tracking metadata to .gsd/worktrees/<id>/meta.json.
#
# Usage:
#   worktree-create.sh --id <MID|SID> --repo <repo-path> [--base <branch>] [--dry-run]
#
# Produces:
#   <repo>/.gsd/worktrees/<id>/   — the worktree checkout
#   <repo>/.gsd/worktrees/<id>.meta.json — tracking metadata
#
# Requires: git, jq, worktree-setup.sh (same dir).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"

ID=""
REPO=""
BASE=""
DRY_RUN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --id)      ID="$2"; shift 2 ;;
    --repo)    REPO="$2"; shift 2 ;;
    --base)    BASE="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done

[ -z "$ID" ]   && { echo "ERROR: --id required (milestone or slice ID, e.g. M001 or S01)" >&2; exit 1; }
[ -z "$REPO" ] && { echo "ERROR: --repo required (path to the git repository)" >&2; exit 1; }
[ -d "$REPO" ] || { echo "ERROR: --repo is not a directory: $REPO" >&2; exit 1; }

REPO_REAL=$(cd "$REPO" && pwd -P)

# Verify it's a git repo
git -C "$REPO_REAL" rev-parse --git-dir >/dev/null 2>&1 \
  || { echo "ERROR: $REPO_REAL is not a git repository" >&2; exit 1; }

# Determine base branch
if [ -z "$BASE" ]; then
  BASE=$(git -C "$REPO_REAL" symbolic-ref --short HEAD 2>/dev/null || echo "main")
fi

# Sanitize ID for branch name (replace non-alphanumeric except dash/underscore)
BRANCH_NAME="milestone/${ID}"
WORKTREE_DIR="$REPO_REAL/.gsd/worktrees/$ID"
META_FILE="$REPO_REAL/.gsd/worktrees/${ID}.meta.json"

# Check if worktree already exists
if [ -d "$WORKTREE_DIR" ]; then
  if git -C "$REPO_REAL" worktree list --porcelain | grep -q "worktree $WORKTREE_DIR"; then
    echo "worktree already exists at $WORKTREE_DIR — skipping creation"
    exit 0
  fi
  echo "ERROR: directory $WORKTREE_DIR exists but is not a registered git worktree" >&2
  echo "  remove it manually or pick a different --id" >&2
  exit 1
fi

# Check if branch already exists (local or remote)
BRANCH_EXISTS=0
if git -C "$REPO_REAL" show-ref --verify --quiet "refs/heads/$BRANCH_NAME" 2>/dev/null; then
  BRANCH_EXISTS=1
fi

if [ "$DRY_RUN" -eq 1 ]; then
  echo "[dry-run] would create:"
  echo "  worktree: $WORKTREE_DIR"
  echo "  branch:   $BRANCH_NAME (from $BASE)"
  echo "  meta:     $META_FILE"
  [ "$BRANCH_EXISTS" -eq 1 ] && echo "  note:     branch already exists, will reuse"
  exit 0
fi

# Create the worktree directory parent
mkdir -p "$(dirname "$WORKTREE_DIR")"

# Create the worktree
if [ "$BRANCH_EXISTS" -eq 1 ]; then
  echo "[worktree-create] reusing existing branch $BRANCH_NAME"
  git -C "$REPO_REAL" worktree add "$WORKTREE_DIR" "$BRANCH_NAME"
else
  echo "[worktree-create] creating branch $BRANCH_NAME from $BASE"
  git -C "$REPO_REAL" worktree add -b "$BRANCH_NAME" "$WORKTREE_DIR" "$BASE"
fi

# Provision the worktree (copy .env, local-services, etc.)
SETUP_SCRIPT="$SCRIPT_DIR/worktree-setup.sh"
if [ -x "$SETUP_SCRIPT" ]; then
  echo "[worktree-create] provisioning via worktree-setup.sh"
  "$SETUP_SCRIPT" --source "$REPO_REAL" --target "$WORKTREE_DIR"
else
  echo "[worktree-create] warning: worktree-setup.sh not found at $SETUP_SCRIPT — skipping provisioning"
fi

# Write tracking metadata
NOW=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
BASE_SHA=$(git -C "$REPO_REAL" rev-parse "$BASE" 2>/dev/null || echo "unknown")
cat > "$META_FILE" <<EOF
{
  "id": "$ID",
  "worktree_path": "$WORKTREE_DIR",
  "branch": "$BRANCH_NAME",
  "base_branch": "$BASE",
  "base_sha": "$BASE_SHA",
  "created_at": "$NOW",
  "status": "active",
  "merged_at": null,
  "session_id": "${CLAUDE_CODE_SESSION_ID:-${FORCED_SESSION_ID:-unknown}}"
}
EOF

echo ""
echo "[worktree-create] done"
echo "  worktree: $WORKTREE_DIR"
echo "  branch:   $BRANCH_NAME"
echo "  base:     $BASE ($BASE_SHA)"
echo "  meta:     $META_FILE"
