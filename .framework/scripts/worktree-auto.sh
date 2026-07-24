#!/usr/bin/env bash
# worktree-auto.sh — Pillar 4. Auto-mode integration for worktree isolation.
#
# Called by GSD auto-mode before/after milestone or slice execution to
# automatically create and merge worktrees based on the isolation preference
# in .gsd/PREFERENCES.md.
#
# Subcommands:
#   enter  --id <MID|SID> --repo <repo-path> [--base <branch>]
#     Check isolation preference. If "worktree", create a worktree via
#     worktree-create.sh and print the working directory for the agent.
#     If "none" or "branch", print the repo path unchanged.
#
#   exit   --id <MID|SID> --repo <repo-path> [--no-cleanup]
#     If a worktree exists for this ID, merge it back via worktree-merge.sh.
#     No-op if isolation is "none" or no worktree was created.
#
#   status --repo <repo-path>
#     List all active worktrees with their metadata.
#
#   check  --repo <repo-path>
#     Reality-Checker mode: validate all active worktrees are healthy.
#
# The isolation preference is read from .gsd/PREFERENCES.md using a simple
# grep for `git.isolation:`. Defaults to "none" if not found.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"

# ----- helpers ---------------------------------------------------------------

_die() { echo "worktree-auto.sh: $*" >&2; exit 1; }

_read_isolation() {
  local repo="$1"
  local prefs="$repo/.gsd/PREFERENCES.md"
  if [ -f "$prefs" ]; then
    local val
    val=$(grep -oP 'git\.isolation:\s*\K\S+' "$prefs" 2>/dev/null \
       || grep -o 'git\.isolation: *[a-z]*' "$prefs" 2>/dev/null | awk '{print $NF}' \
       || echo "")
    case "$val" in
      worktree|branch|none) echo "$val"; return ;;
    esac
  fi
  echo "none"
}

# ----- enter -----------------------------------------------------------------

cmd_enter() {
  local id="" repo="" base=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --id)   id="$2"; shift 2 ;;
      --repo) repo="$2"; shift 2 ;;
      --base) base="$2"; shift 2 ;;
      *) _die "enter: unknown arg $1" ;;
    esac
  done
  [ -z "$id" ]   && _die "enter: --id required"
  [ -z "$repo" ] && _die "enter: --repo required"
  [ -d "$repo" ] || _die "enter: --repo not a directory: $repo"

  local repo_real; repo_real=$(cd "$repo" && pwd -P)
  local isolation; isolation=$(_read_isolation "$repo_real")

  case "$isolation" in
    worktree)
      local create_args=(--id "$id" --repo "$repo_real")
      [ -n "$base" ] && create_args+=(--base "$base")
      "$SCRIPT_DIR/worktree-create.sh" "${create_args[@]}" >&2
      # Print the worktree path on stdout for the caller to capture
      echo "$repo_real/.gsd/worktrees/$id"
      ;;
    branch)
      local branch="milestone/$id"
      local current
      current=$(git -C "$repo_real" symbolic-ref --short HEAD 2>/dev/null || echo "main")
      if ! git -C "$repo_real" show-ref --verify --quiet "refs/heads/$branch" 2>/dev/null; then
        local base_ref="${base:-$current}"
        git -C "$repo_real" checkout -b "$branch" "$base_ref" >&2
        echo "[worktree-auto] created branch $branch from $base_ref" >&2
      else
        git -C "$repo_real" checkout "$branch" >&2
        echo "[worktree-auto] switched to existing branch $branch" >&2
      fi
      echo "$repo_real"
      ;;
    none|*)
      echo "[worktree-auto] isolation=none — working in-place" >&2
      echo "$repo_real"
      ;;
  esac
}

# ----- exit ------------------------------------------------------------------

cmd_exit() {
  local id="" repo="" no_cleanup=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --id)         id="$2"; shift 2 ;;
      --repo)       repo="$2"; shift 2 ;;
      --no-cleanup) no_cleanup="--no-cleanup"; shift ;;
      *) _die "exit: unknown arg $1" ;;
    esac
  done
  [ -z "$id" ]   && _die "exit: --id required"
  [ -z "$repo" ] && _die "exit: --repo required"
  [ -d "$repo" ] || _die "exit: --repo not a directory: $repo"

  local repo_real; repo_real=$(cd "$repo" && pwd -P)
  local isolation; isolation=$(_read_isolation "$repo_real")
  local meta="$repo_real/.gsd/worktrees/${id}.meta.json"

  case "$isolation" in
    worktree)
      if [ -f "$meta" ]; then
        local merge_args=(--id "$id" --repo "$repo_real")
        [ -n "$no_cleanup" ] && merge_args+=("$no_cleanup")
        "$SCRIPT_DIR/worktree-merge.sh" "${merge_args[@]}"
      else
        echo "[worktree-auto] no metadata found for $id — nothing to merge" >&2
      fi
      ;;
    branch)
      local branch="milestone/$id"
      local base="${BASE_BRANCH:-main}"
      if git -C "$repo_real" show-ref --verify --quiet "refs/heads/$branch" 2>/dev/null; then
        local current
        current=$(git -C "$repo_real" symbolic-ref --short HEAD 2>/dev/null || echo "")
        if [ "$current" = "$branch" ]; then
          git -C "$repo_real" checkout "$base" >&2
        fi
        local ahead
        ahead=$(git -C "$repo_real" rev-list --count "$base..$branch" 2>/dev/null || echo "0")
        if [ "$ahead" -gt 0 ]; then
          git -C "$repo_real" merge --no-edit "$branch" >&2
          echo "[worktree-auto] merged branch $branch into $base ($ahead commits)" >&2
        fi
        if [ -z "$no_cleanup" ]; then
          git -C "$repo_real" branch -d "$branch" 2>/dev/null >&2 || true
          echo "[worktree-auto] deleted branch $branch" >&2
        fi
      else
        echo "[worktree-auto] branch $branch does not exist — nothing to merge" >&2
      fi
      ;;
    none|*)
      echo "[worktree-auto] isolation=none — nothing to merge" >&2
      ;;
  esac
}

# ----- status ----------------------------------------------------------------

cmd_status() {
  local repo=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --repo) repo="$2"; shift 2 ;;
      *) _die "status: unknown arg $1" ;;
    esac
  done
  [ -z "$repo" ] && _die "status: --repo required"
  [ -d "$repo" ] || _die "status: --repo not a directory: $repo"

  local repo_real; repo_real=$(cd "$repo" && pwd -P)
  local wt_dir="$repo_real/.gsd/worktrees"
  local isolation; isolation=$(_read_isolation "$repo_real")

  echo "# Worktree Status"
  echo "isolation: $isolation"
  echo ""

  if [ ! -d "$wt_dir" ]; then
    echo "(no worktrees directory)"
    return
  fi

  local count=0
  for meta in "$wt_dir"/*.meta.json; do
    [ -f "$meta" ] || continue
    count=$((count + 1))
    local id branch status created
    id=$(jq -r '.id' "$meta")
    branch=$(jq -r '.branch' "$meta")
    status=$(jq -r '.status' "$meta")
    created=$(jq -r '.created_at' "$meta")
    printf '%-12s %-30s %-10s %s\n' "$id" "$branch" "$status" "$created"
  done

  if [ "$count" -eq 0 ]; then
    echo "(no tracked worktrees)"
  else
    echo ""
    echo "$count worktree(s) tracked"
  fi

  # Also show git's own worktree list for comparison
  echo ""
  echo "## git worktree list"
  git -C "$repo_real" worktree list 2>/dev/null || echo "(not a git repo)"
}

# ----- check -----------------------------------------------------------------

cmd_check() {
  local repo=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --repo) repo="$2"; shift 2 ;;
      *) _die "check: unknown arg $1" ;;
    esac
  done
  [ -z "$repo" ] && _die "check: --repo required"
  [ -d "$repo" ] || _die "check: --repo not a directory: $repo"

  local repo_real; repo_real=$(cd "$repo" && pwd -P)
  local wt_dir="$repo_real/.gsd/worktrees"
  local errors=0

  if [ ! -d "$wt_dir" ]; then
    echo "worktree-auto --check: PASS (no worktrees directory)"
    exit 0
  fi

  for meta in "$wt_dir"/*.meta.json; do
    [ -f "$meta" ] || continue
    local id status wt_path branch
    id=$(jq -r '.id' "$meta")
    status=$(jq -r '.status' "$meta")
    wt_path=$(jq -r '.worktree_path' "$meta")
    branch=$(jq -r '.branch' "$meta")

    if [ "$status" = "active" ]; then
      # Verify the worktree directory exists
      if [ ! -d "$wt_path" ]; then
        echo "FAIL: $id — worktree dir $wt_path missing but status=active" >&2
        errors=$((errors + 1))
      fi
      # Verify the branch exists
      if ! git -C "$repo_real" show-ref --verify --quiet "refs/heads/$branch" 2>/dev/null; then
        echo "FAIL: $id — branch $branch does not exist but status=active" >&2
        errors=$((errors + 1))
      fi
    fi
  done

  # Check for orphaned worktrees (exist on disk but no metadata)
  while IFS= read -r wt_entry; do
    [ -z "$wt_entry" ] && continue
    local wt_line_path
    wt_line_path=$(echo "$wt_entry" | awk '{print $1}')
    # Skip the main worktree
    [ "$wt_line_path" = "$repo_real" ] && continue
    # Check if this worktree is under .gsd/worktrees/
    case "$wt_line_path" in
      "$wt_dir"/*)
        local dirname
        dirname=$(basename "$wt_line_path")
        if [ ! -f "$wt_dir/${dirname}.meta.json" ]; then
          echo "WARN: orphan worktree at $wt_line_path (no .meta.json)" >&2
        fi
        ;;
    esac
  done < <(git -C "$repo_real" worktree list 2>/dev/null || true)

  if [ "$errors" -eq 0 ]; then
    echo "worktree-auto --check: PASS"
    exit 0
  fi
  echo "worktree-auto --check: $errors failure(s)" >&2
  exit 1
}

# ----- dispatch --------------------------------------------------------------

CMD="${1:---help}"
[ "$#" -gt 0 ] && shift || true

case "$CMD" in
  enter)   cmd_enter "$@" ;;
  exit)    cmd_exit "$@" ;;
  status)  cmd_status "$@" ;;
  check)   cmd_check "$@" ;;
  --help|-h|help)
    echo "usage: worktree-auto.sh <enter|exit|status|check> [options]"
    echo ""
    echo "subcommands:"
    echo "  enter  --id <ID> --repo <path> [--base <branch>]  create/enter isolation"
    echo "  exit   --id <ID> --repo <path> [--no-cleanup]     merge back + cleanup"
    echo "  status --repo <path>                               list active worktrees"
    echo "  check  --repo <path>                               validate worktree health"
    exit 0
    ;;
  *)
    _die "unknown subcommand: $CMD (try --help)"
    ;;
esac
