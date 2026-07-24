#!/usr/bin/env bash
# worktree-merge.sh — Pillar 4. Merge a completed worktree branch back to its
# base branch, clean up the worktree, and update tracking metadata.
#
# Usage:
#   worktree-merge.sh --id <MID|SID> --repo <repo-path> [--no-cleanup] [--dry-run]
#
# Reads <repo>/.gsd/worktrees/<id>.meta.json for branch/base info.
# Merges the worktree branch into the base branch (fast-forward preferred,
# merge commit if necessary). Removes the worktree and optionally the branch.
#
# Requires: git, jq
set -euo pipefail

ID=""
REPO=""
NO_CLEANUP=0
DRY_RUN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --id)         ID="$2"; shift 2 ;;
    --repo)       REPO="$2"; shift 2 ;;
    --no-cleanup) NO_CLEANUP=1; shift ;;
    --dry-run)    DRY_RUN=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done

[ -z "$ID" ]   && { echo "ERROR: --id required" >&2; exit 1; }
[ -z "$REPO" ] && { echo "ERROR: --repo required" >&2; exit 1; }
[ -d "$REPO" ] || { echo "ERROR: --repo is not a directory: $REPO" >&2; exit 1; }

REPO_REAL=$(cd "$REPO" && pwd -P)
META_FILE="$REPO_REAL/.gsd/worktrees/${ID}.meta.json"
WORKTREE_DIR="$REPO_REAL/.gsd/worktrees/$ID"

# Read metadata
[ -f "$META_FILE" ] || { echo "ERROR: no metadata at $META_FILE — was this worktree created with worktree-create.sh?" >&2; exit 1; }

BRANCH=$(jq -r '.branch' "$META_FILE")
BASE_BRANCH=$(jq -r '.base_branch' "$META_FILE")
STATUS=$(jq -r '.status' "$META_FILE")

[ -z "$BRANCH" ] || [ "$BRANCH" = "null" ] && { echo "ERROR: missing .branch in $META_FILE" >&2; exit 1; }
[ -z "$BASE_BRANCH" ] || [ "$BASE_BRANCH" = "null" ] && { echo "ERROR: missing .base_branch in $META_FILE" >&2; exit 1; }

if [ "$STATUS" = "merged" ]; then
  echo "worktree $ID is already merged (status=merged in meta) — nothing to do"
  exit 0
fi

# Verify the worktree branch exists
git -C "$REPO_REAL" show-ref --verify --quiet "refs/heads/$BRANCH" 2>/dev/null \
  || { echo "ERROR: branch $BRANCH does not exist" >&2; exit 1; }

# Check for uncommitted changes in the worktree
if [ -d "$WORKTREE_DIR" ]; then
  if [ -n "$(git -C "$WORKTREE_DIR" status --porcelain 2>/dev/null)" ]; then
    echo "ERROR: worktree at $WORKTREE_DIR has uncommitted changes" >&2
    echo "  commit or stash them before merging" >&2
    exit 1
  fi
fi

# Count commits ahead of base
AHEAD=$(git -C "$REPO_REAL" rev-list --count "$BASE_BRANCH..$BRANCH" 2>/dev/null || echo "0")
if [ "$AHEAD" = "0" ]; then
  echo "branch $BRANCH has no commits ahead of $BASE_BRANCH — nothing to merge"
  echo "  (proceeding to cleanup)"
else
  echo "[worktree-merge] $BRANCH is $AHEAD commit(s) ahead of $BASE_BRANCH"
fi

if [ "$DRY_RUN" -eq 1 ]; then
  echo "[dry-run] would merge $BRANCH into $BASE_BRANCH ($AHEAD commits)"
  [ "$NO_CLEANUP" -eq 0 ] && echo "[dry-run] would remove worktree + branch"
  exit 0
fi

# Perform the merge from main repo checkout
# Save current branch to restore after merge
CURRENT_BRANCH=$(git -C "$REPO_REAL" symbolic-ref --short HEAD 2>/dev/null || echo "")

if [ "$AHEAD" -gt 0 ]; then
  # Checkout base branch in main repo
  if [ "$CURRENT_BRANCH" != "$BASE_BRANCH" ]; then
    # Verify main repo is clean before switching
    if [ -n "$(git -C "$REPO_REAL" status --porcelain 2>/dev/null)" ]; then
      echo "ERROR: main repo at $REPO_REAL has uncommitted changes — cannot switch to $BASE_BRANCH for merge" >&2
      exit 1
    fi
    git -C "$REPO_REAL" checkout "$BASE_BRANCH"
  fi

  # Try fast-forward first, fall back to merge commit
  if git -C "$REPO_REAL" merge --ff-only "$BRANCH" 2>/dev/null; then
    echo "[worktree-merge] fast-forward merge: $BASE_BRANCH now includes $BRANCH"
  else
    git -C "$REPO_REAL" merge --no-edit "$BRANCH"
    echo "[worktree-merge] merge commit created on $BASE_BRANCH"
  fi

  # Restore original branch if we switched
  if [ -n "$CURRENT_BRANCH" ] && [ "$CURRENT_BRANCH" != "$BASE_BRANCH" ]; then
    git -C "$REPO_REAL" checkout "$CURRENT_BRANCH"
  fi
fi

# Cleanup
if [ "$NO_CLEANUP" -eq 0 ]; then
  # Remove the worktree
  if [ -d "$WORKTREE_DIR" ]; then
    echo "[worktree-merge] removing worktree at $WORKTREE_DIR"
    git -C "$REPO_REAL" worktree remove "$WORKTREE_DIR" --force 2>/dev/null \
      || { echo "warning: git worktree remove failed, removing directory manually" >&2; rm -rf "$WORKTREE_DIR"; }
  fi

  # Delete the branch (it's fully merged now)
  if git -C "$REPO_REAL" show-ref --verify --quiet "refs/heads/$BRANCH" 2>/dev/null; then
    git -C "$REPO_REAL" branch -d "$BRANCH" 2>/dev/null \
      && echo "[worktree-merge] deleted branch $BRANCH" \
      || echo "[worktree-merge] warning: could not delete branch $BRANCH (may need -D if not fully merged)"
  fi

  # Prune worktree metadata
  git -C "$REPO_REAL" worktree prune 2>/dev/null || true
fi

# Update metadata
NOW=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
MERGE_SHA=$(git -C "$REPO_REAL" rev-parse HEAD 2>/dev/null || echo "unknown")
UPDATED=$(jq -c --arg ts "$NOW" --arg sha "$MERGE_SHA" \
  '.status = "merged" | .merged_at = $ts | .merge_sha = $sha' "$META_FILE")
printf '%s\n' "$UPDATED" > "$META_FILE"

echo ""
echo "[worktree-merge] done"
echo "  merged:   $BRANCH -> $BASE_BRANCH"
echo "  commits:  $AHEAD"
echo "  cleanup:  $([ "$NO_CLEANUP" -eq 0 ] && echo "worktree + branch removed" || echo "skipped (--no-cleanup)")"
echo "  meta:     $META_FILE (status=merged)"
