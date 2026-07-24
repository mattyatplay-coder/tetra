#!/usr/bin/env bash
# worktree-setup.sh — one-command post-create ritual for FF5 managed worktrees.
# Replaces the ~20-30 min per-slice rediscovery: node_modules symlinks,
# backend/.env copy, webpack dev command, jest heap, playwright baseURL pin.
# Facts: .ff5-evidence/S100/research-notes.md (S99 ground truth, 2026-07-22).
set -euo pipefail

usage() {
  echo "Usage: worktree-setup.sh --source-repo <primary-checkout> --slice-id <id>" >&2
  exit 64
}

SOURCE="" SLICE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --source-repo) SOURCE="${2:-}"; shift 2 ;;
    --slice-id) SLICE="${2:-}"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "Unknown argument: $1" >&2; usage ;;
  esac
done
[ -n "$SOURCE" ] && [ -n "$SLICE" ] || usage

SOURCE="$(cd "$SOURCE" && pwd -P)"
git -C "$SOURCE" rev-parse --show-toplevel >/dev/null || { echo "FAIL: not a git repo: $SOURCE" >&2; exit 1; }

# Mirror safeSegment() in ff5-managed-worktrees.mjs: non-[A-Za-z0-9._-] -> _
SAFE_BASE="$(basename "$SOURCE" | sed 's/[^A-Za-z0-9._-]/_/g')"
WT="$(dirname "$SOURCE")/.ff5-worktrees/$SAFE_BASE/$SLICE"
[ -d "$WT" ] || { echo "FAIL: worktree missing: $WT (run ./ff5 worktrees create first)" >&2; exit 1; }
WT="$(cd "$WT" && pwd -P)"
git -C "$SOURCE" worktree list --porcelain | grep -qx "worktree $WT" \
  || { echo "FAIL: $WT is not a registered git worktree of $SOURCE" >&2; exit 1; }

# node_modules symlinks (frontend + backend; no root-level link — S99-proven).
for pkg in frontend backend; do
  src="$SOURCE/$pkg/node_modules"
  dst="$WT/$pkg/node_modules"
  [ -d "$WT/$pkg" ] || { echo "skip: $pkg/ absent in worktree"; continue; }
  [ -d "$src" ] || { echo "FAIL: primary has no $pkg/node_modules to link (run npm install in primary)" >&2; exit 1; }
  if [ -L "$dst" ]; then
    target="$(readlink "$dst")"
    if [ "$target" = "$src" ]; then
      echo "ok: $pkg/node_modules already linked"
    else
      echo "FAIL: $pkg/node_modules is a symlink to unexpected target: $target (expected $src)" >&2
      exit 1
    fi
  elif [ -e "$dst" ]; then
    # ponytail: independently-installed deps are valid (live state of S95/S76) — leave them.
    echo "notice: $pkg/node_modules is a real directory (own install) — leaving as-is"
  else
    ln -s "$src" "$dst"
    [ -e "$dst/.package-lock.json" ] || [ -d "$dst" ] || { echo "FAIL: created symlink does not resolve: $dst" >&2; exit 1; }
    echo "ok: linked $pkg/node_modules -> primary"
  fi
done

# backend/.env — gitignored, runtime-required; copy from primary if missing.
if [ -d "$WT/backend" ] && [ ! -e "$WT/backend/.env" ]; then
  if [ -f "$SOURCE/backend/.env" ]; then
    cp "$SOURCE/backend/.env" "$WT/backend/.env"
    echo "ok: copied backend/.env from primary"
  else
    echo "warn: no backend/.env in primary to copy"
  fi
fi

# Port 3010: busy is legitimate (another active worktree) — warn, never fail.
if holder="$(lsof -nP -iTCP:3010 -sTCP:LISTEN 2>/dev/null | tail -n +2)" && [ -n "$holder" ]; then
  echo "warn: port 3010 busy — stop the other worktree dev server or pass a different -p:"
  echo "$holder"
fi

if [ -n "$(git -C "$SOURCE" status --porcelain)" ]; then
  echo "warn: primary checkout is dirty (does not affect this worktree)"
fi

cat <<EOF

Worktree ready: $WT
Run from the worktree:
  frontend dev : cd $WT/frontend && npx next dev --webpack -p 3010
  backend tests: cd $WT/backend && NODE_OPTIONS=--max-old-space-size=8192 npx jest --testPathPatterns <pattern>
  playwright   : cd $WT/frontend && FRONTEND_URL=http://localhost:3010 npx playwright test
(--webpack is required: Next 16 turbopack rejects the out-of-tree node_modules symlink)
EOF
