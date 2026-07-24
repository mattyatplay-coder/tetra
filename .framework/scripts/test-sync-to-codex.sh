#!/usr/bin/env bash
# test-sync-to-codex.sh — acceptance gate for HB5 sync-to-codex.sh.
#
# Runs the real script against a hermetic temp fixture (via the env overrides),
# so it never touches the live workspace. Asserts the HB5 acceptance criteria:
#   1. A framework skill is mirrored into the Codex .agents/ view (whole dir).
#   2. The root AGENTS.md gets a seeded, fenced skills index.
#   3. User-authored content outside the fence survives a sync.
#   4. RUN-TWICE IDEMPOTENCY: AGENTS.md is byte-identical on the second run.
#   5. Editing a framework skill + re-sync updates the .agents/ copy.
#   6. --check exits 0 in sync, 1 on drift.
#   7. Codex-only orphan skills are reported, NOT deleted.
#
# Usage: test-sync-to-codex.sh
# Exit:  0 = all pass, 1 = one or more failed
set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd -P)
SCRIPT="$SCRIPT_DIR/sync-to-codex.sh"

FAILED=0
pass() { printf '✓ %s\n' "$1"; }
fail() { printf '✗ %s\n' "$1" >&2; FAILED=$((FAILED + 1)); }

[ -f "$SCRIPT" ] || { echo "✗ sync-to-codex.sh not found at $SCRIPT" >&2; exit 1; }

# --- build fixture ----------------------------------------------------------
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$TMP/.framework/skills/alpha-skill"
cat > "$TMP/.framework/skills/alpha-skill/SKILL.md" <<'EOF'
---
name: alpha-skill
description: First fixture skill, single file.
status: working
---
# alpha-skill
body
EOF

# multi-file skill — proves whole-dir mirror (not just SKILL.md)
mkdir -p "$TMP/.framework/skills/beta-skill"
cat > "$TMP/.framework/skills/beta-skill/SKILL.md" <<'EOF'
---
name: beta-skill
description: Second fixture skill with a helper file.
status: working
---
# beta-skill
EOF
echo "console.log('helper');" > "$TMP/.framework/skills/beta-skill/beta.workflow.js"

# a Codex-only orphan that must be preserved
mkdir -p "$TMP/.agents/skills/orphan-skill"
echo "orphan body" > "$TMP/.agents/skills/orphan-skill/SKILL.md"

# user-authored AGENTS.md with a sentinel line that must survive
SENTINEL="DO-NOT-CLOBBER-this-user-line-42"
cat > "$TMP/AGENTS.md" <<EOF
# AGENTS.md — fixture

Hand-written prose. $SENTINEL

## Phase 1
content
EOF

run() { AGENTOS_FRAMEWORK_DIR="$TMP/.framework" AGENTOS_WORKSPACE_DIR="$TMP" bash "$SCRIPT" "$@"; }

# --- 1. first sync mirrors skills ------------------------------------------
run >/dev/null
if [ -f "$TMP/.agents/skills/alpha-skill/SKILL.md" ]; then pass "1a: single-file skill mirrored to .agents/"; else fail "1a: alpha-skill not mirrored"; fi
if [ -f "$TMP/.agents/skills/beta-skill/beta.workflow.js" ]; then pass "1b: multi-file skill helper mirrored"; else fail "1b: beta.workflow.js not mirrored"; fi

# --- 2. AGENTS.md index seeded ---------------------------------------------
if grep -qF "BEGIN FRAMEWORK:skills" "$TMP/AGENTS.md" && grep -qF "**/alpha-skill**" "$TMP/AGENTS.md"; then
  pass "2: AGENTS.md index seeded with fenced markers + skill entry"
else
  fail "2: AGENTS.md index not seeded"
fi

# --- 3. user content survives ----------------------------------------------
if grep -qF "$SENTINEL" "$TMP/AGENTS.md"; then pass "3: user sentinel line survived sync"; else fail "3: user content clobbered"; fi

# --- 4. RUN-TWICE IDEMPOTENCY (the hard gate) ------------------------------
H1=$(cksum < "$TMP/AGENTS.md")
run >/dev/null
H2=$(cksum < "$TMP/AGENTS.md")
if [ "$H1" = "$H2" ]; then pass "4: AGENTS.md byte-identical on second run (idempotent)"; else fail "4: AGENTS.md changed on re-sync — NOT idempotent"; fi

# --- 5. editing a framework skill propagates -------------------------------
echo "EDITED-CONTENT-marker" >> "$TMP/.framework/skills/alpha-skill/SKILL.md"
run >/dev/null
if grep -qF "EDITED-CONTENT-marker" "$TMP/.agents/skills/alpha-skill/SKILL.md"; then
  pass "5: edit in .framework/ propagated to .agents/ on re-sync"
else
  fail "5: framework edit did not propagate"
fi

# --- 6. --check semantics ---------------------------------------------------
if run --check >/dev/null 2>&1; then pass "6a: --check exits 0 when in sync"; else fail "6a: --check false-positive on synced tree"; fi
# introduce drift in the source, then --check must fail
echo "drift" >> "$TMP/.framework/skills/beta-skill/SKILL.md"
if run --check >/dev/null 2>&1; then fail "6b: --check did not detect drift"; else pass "6b: --check exits 1 on drift"; fi
run >/dev/null  # re-sync to clear drift

# --- 7. orphan preserved ----------------------------------------------------
if [ -f "$TMP/.agents/skills/orphan-skill/SKILL.md" ]; then pass "7: codex-only orphan preserved (not deleted)"; else fail "7: orphan skill was deleted"; fi

echo ""
if [ "$FAILED" -eq 0 ]; then echo "✓ all sync-to-codex checks passed"; exit 0; fi
echo "✗ $FAILED check(s) failed" >&2
exit 1
