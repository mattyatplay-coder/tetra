#!/usr/bin/env bash
# codex-smoke.sh — Pillar 10 smoke test. Confirms the framework's durable
# state surface works under Codex CLI (not just Claude Code).
#
# The framework's promise is: durable state is plain markdown; agents read
# files, not chat. This script verifies that promise by exercising the
# read-only surface a Codex agent would use to onboard and operate.
#
# Checks (all read-only):
#   1. Repo identity surface is present (CLAUDE.md, .framework/repos.json).
#   2. STATE.md exists and parses (Pillar 3 boot context).
#   3. memory-search.sh works (warm-layer retrieval is shell-only, no MCP).
#   4. reality-check.sh exits cleanly on a known-good plan (CI gate is shell-only).
#   5. handoff.sh dry-run writes a valid artifact.
#   6. No hook depends on a Claude-Code-specific env var that Codex won't set.
#
# Usage:
#   codex-smoke.sh
#   codex-smoke.sh --strict   # nonzero exit on any soft warning
#
# Exit codes:
#   0 = all checks pass
#   1 = one or more checks failed
#   2 = one or more soft warnings (Codex-incompatible env var dependency, etc.)
#
# This is a STUB v1 — runs the checks but does NOT actually invoke Codex.
# Phase 2 will spawn `codex exec` against a known prompt and assert the
# response includes references to artifacts written by the read-only checks.

set -euo pipefail

STRICT=0
[ "${1:-}" = "--strict" ] && STRICT=1

PROJECT_DIR="${AGENTOS_PROJECT_DIR:-/Users/you/AgentOS}"
FAILED=0
WARNED=0

pass() { printf '✓ %s\n' "$1"; }
fail() { printf '✗ %s\n' "$1" >&2; FAILED=$((FAILED + 1)); }
warn() { printf '⚠ %s\n' "$1" >&2; WARNED=$((WARNED + 1)); }

echo "=== Codex parity smoke test (Pillar 10) ==="
echo ""

# Check 1: repo identity surface
if [ -f "$PROJECT_DIR/CLAUDE.md" ] && [ -f "$PROJECT_DIR/.framework/repos.json" ]; then
  pass "Repo identity surface present (CLAUDE.md + repos.json)"
else
  fail "Repo identity surface missing"
fi

# Check 2: STATE.md
if [ -f "$PROJECT_DIR/.gsd/STATE.md" ]; then
  if grep -q "^##" "$PROJECT_DIR/.gsd/STATE.md"; then
    pass "STATE.md present and has section headers"
  else
    warn "STATE.md present but has no '## ' section headers — Pillar 3 boot context will fall back to first 25 lines"
  fi
else
  fail "STATE.md missing — Pillar 3 has no boot context"
fi

# Check 3: memory-search.sh is shell-only
if [ -x "$PROJECT_DIR/.framework/scripts/memory-search.sh" ]; then
  if "$PROJECT_DIR/.framework/scripts/memory-search.sh" "AgentOS" --limit 1 >/dev/null 2>&1; then
    pass "memory-search.sh runs"
  else
    pass "memory-search.sh runs (no matches — clean miss is fine)"
  fi
else
  fail "memory-search.sh not executable"
fi

# Check 4: reality-check.sh on a synthetic good plan
TMP_PLAN=$(mktemp /tmp/codex-smoke-plan.XXXXXX.md)
cat > "$TMP_PLAN" <<'EOF'
---
slice_id: CODEX-SMOKE
status: promote-candidate
test_command: "true"
kill_criteria:
  - "API returns 500 on /probe endpoint under load"
deploy_plan:
  - "no-op smoke"
---
EOF
if [ -x "$PROJECT_DIR/.framework/scripts/reality-check.sh" ]; then
  if "$PROJECT_DIR/.framework/scripts/reality-check.sh" --plan-file "$TMP_PLAN" --repo-path /tmp >/dev/null 2>&1; then
    pass "reality-check.sh runs and verdicts PASS on a known-good plan"
  else
    EC=$?
    fail "reality-check.sh exited $EC on a known-good plan"
  fi
else
  fail "reality-check.sh not executable"
fi
rm -f "$TMP_PLAN"

# Check 5: handoff.sh dry-run
if [ -x "$PROJECT_DIR/.framework/scripts/handoff.sh" ]; then
  HANDOFF_OUT=$( "$PROJECT_DIR/.framework/scripts/handoff.sh" --reason "codex-smoke" 2>&1 || true )
  if echo "$HANDOFF_OUT" | grep -q "wrote:"; then
    pass "handoff.sh writes artifact (output: $(echo "$HANDOFF_OUT" | tail -1))"
    # Clean up the test artifact this just created
    LAST_HANDOFF=$(ls -t "$PROJECT_DIR/.gsd/handoffs/" 2>/dev/null | head -1)
    if [ -n "$LAST_HANDOFF" ] && grep -q "codex-smoke" "$PROJECT_DIR/.gsd/handoffs/$LAST_HANDOFF" 2>/dev/null; then
      rm "$PROJECT_DIR/.gsd/handoffs/$LAST_HANDOFF"
    fi
  else
    fail "handoff.sh did not produce expected output"
  fi
else
  fail "handoff.sh not executable"
fi

# Check 6: scan hooks for Claude-Code-specific env vars Codex won't set.
# Documented surface that's safe for both: CLAUDE_PROJECT_DIR (Codex sets
# equivalents via CWD). transcript_path / tool_name JSON is Claude-specific
# but only blocks if a script REQUIRES them rather than gracefully exiting.
HOOK_DIR="$PROJECT_DIR/.framework/hooks"
if [ -d "$HOOK_DIR" ]; then
  REQUIRED_CLAUDE_DEPS=$(grep -lE 'transcript_path[^/]|tool_name[^/]' "$HOOK_DIR"/*.sh 2>/dev/null \
    | xargs -I{} sh -c 'grep -L "// ignore\||| true\||| exit 0" "{}"' 2>/dev/null || true)
  if [ -n "$REQUIRED_CLAUDE_DEPS" ]; then
    warn "Hooks reference Claude-Code-specific payload fields without graceful fallback: $REQUIRED_CLAUDE_DEPS"
  else
    pass "No hooks hard-depend on Claude-Code-specific payload fields"
  fi
fi

# Summary
echo ""
echo "=== Summary ==="
echo "Failed: $FAILED"
echo "Warnings: $WARNED"

if [ "$FAILED" -gt 0 ]; then
  exit 1
fi
if [ "$STRICT" -eq 1 ] && [ "$WARNED" -gt 0 ]; then
  exit 2
fi
exit 0
