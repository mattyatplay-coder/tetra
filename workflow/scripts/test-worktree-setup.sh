#!/usr/bin/env bash
# Smoke test for worktree-setup.sh against a throwaway fixture repo.
# Asserts: symlink creation, idempotent re-run, real-dir passthrough,
# backend/.env copy, wrong-target symlink failure.
set -euo pipefail

SCRIPT="$(cd "$(dirname "$0")" && pwd -P)/worktree-setup.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

fail() { echo "FAIL: $1" >&2; exit 1; }

# Fixture primary: git repo with frontend/backend, node_modules, backend/.env.
PRIMARY="$TMP/primary"
mkdir -p "$PRIMARY"/{frontend,backend}
git -C "$PRIMARY" init -q -b main
printf '{}\n' > "$PRIMARY/frontend/package.json"
printf '{}\n' > "$PRIMARY/backend/package.json"
git -C "$PRIMARY" add -A
git -C "$PRIMARY" -c user.email=t@t -c user.name=t commit -qm fixture
mkdir -p "$PRIMARY/frontend/node_modules" "$PRIMARY/backend/node_modules"
printf 'SECRET=1\n' > "$PRIMARY/backend/.env"

# Managed-layout worktree: <parent>/.ff5-worktrees/<basename>/<slice>
SLICE="S1-test"
WT="$TMP/.ff5-worktrees/primary/$SLICE"
mkdir -p "$(dirname "$WT")"
git -C "$PRIMARY" worktree add -q -b test-branch "$WT" HEAD

# 1. First run: creates both symlinks + copies .env.
bash "$SCRIPT" --source-repo "$PRIMARY" --slice-id "$SLICE" >/dev/null
[ -L "$WT/frontend/node_modules" ] || fail "frontend symlink not created"
[ -L "$WT/backend/node_modules" ] || fail "backend symlink not created"
[ -f "$WT/backend/.env" ] || fail "backend/.env not copied"

# 2. Idempotent re-run.
bash "$SCRIPT" --source-repo "$PRIMARY" --slice-id "$SLICE" >/dev/null || fail "re-run not idempotent"

# 3. Real-dir passthrough: replace frontend symlink with a real dir — must pass.
rm "$WT/frontend/node_modules"
mkdir "$WT/frontend/node_modules"
out="$(bash "$SCRIPT" --source-repo "$PRIMARY" --slice-id "$SLICE")" || fail "real dir rejected"
printf '%s' "$out" | grep -q "real directory" || fail "no real-dir notice"

# 4. Wrong-target symlink must fail.
rm -rf "$WT/frontend/node_modules"
ln -s "$TMP" "$WT/frontend/node_modules"
if bash "$SCRIPT" --source-repo "$PRIMARY" --slice-id "$SLICE" >/dev/null 2>&1; then
  fail "wrong-target symlink accepted"
fi

# 5. Missing worktree must fail.
if bash "$SCRIPT" --source-repo "$PRIMARY" --slice-id "nope" >/dev/null 2>&1; then
  fail "missing worktree accepted"
fi

echo "PASS test-worktree-setup"
