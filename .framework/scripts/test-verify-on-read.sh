#!/usr/bin/env bash
# test-verify-on-read.sh — 3-tier test suite for the verify-on-read memory system.
# Usage: bash test-verify-on-read.sh
# Exit 0 = all tests pass, exit 1 = at least one failure.

set -uo pipefail

RUNNER="/Users/you/AgentOS/.framework/scripts/verify-memory-hint.sh"
MEMORY_DIR="/Users/you/.claude/projects/-Users-you-AgentOS/memory"
TMPDIR_TEST=$(mktemp -d)
PASS_COUNT=0
FAIL_COUNT=0

cleanup() { rm -rf "$TMPDIR_TEST"; }
trap cleanup EXIT

pass() { PASS_COUNT=$((PASS_COUNT + 1)); printf "  ✓ %s\n" "$1"; }
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); printf "  ✗ %s (got: %s)\n" "$1" "$2"; }

assert_result() {
  local label="$1" file="$2" expected="$3"
  local output
  output=$(bash "$RUNNER" "$file" 2>&1)
  local actual
  actual=$(echo "$output" | grep -o '"result":"[^"]*"' | head -1 | cut -d'"' -f4)
  if [[ "$actual" == "$expected" ]]; then
    pass "$label"
  else
    fail "$label" "result=$actual, expected=$expected"
  fi
}

make_memory() {
  local mem_name="$1"
  local mem_hint="$2"
  local file="$TMPDIR_TEST/$mem_name.md"
  printf '%s\n' "---" \
    "name: $mem_name" \
    "description: test memory" \
    "metadata:" \
    "  type: project" \
    "  verify_hint: \"$mem_hint\"" \
    "---" \
    "Test content." > "$file"
  echo "$file"
}

make_memory_no_hint() {
  local name="$1" file="$TMPDIR_TEST/$name.md"
  cat > "$file" << 'ENDMEM'
---
name: test-no-hint
description: test memory
metadata:
  type: feedback
---
Test content.
ENDMEM
  echo "$file"
}

# ============================================================
echo "=== TIER 1: Unit tests — runner correctness ==="
echo ""
echo "--- Pass cases (5) ---"

F=$(make_memory "pass-test-f" "test -f $RUNNER")
assert_result "test -f on existing file" "$F" "pass"

F=$(make_memory "pass-test-d" "test -d /Users/you/AgentOS")
assert_result "test -d on existing dir" "$F" "pass"

F=$(make_memory "pass-grep" "grep -q 'verify_hint' $RUNNER")
assert_result "grep -q matching pattern" "$F" "pass"

F=$(make_memory "pass-ls" "ls /Users/you/AgentOS/.framework/scripts/verify-memory-hint.sh")
assert_result "ls on existing path" "$F" "pass"

F=$(make_memory "pass-grep-single" "grep -q 'set -euo pipefail' $RUNNER")
assert_result "grep -q specific string" "$F" "pass"

echo ""
echo "--- Stale cases (5) ---"

F=$(make_memory "stale-test-f" "test -f /nonexistent/path/xyz123.md")
assert_result "test -f on missing file" "$F" "stale"

F=$(make_memory "stale-test-d" "test -d /nonexistent/dir/xyz123")
assert_result "test -d on missing dir" "$F" "stale"

F=$(make_memory "stale-grep" "grep -q 'NONEXISTENT_STRING_xyz123' $RUNNER")
assert_result "grep -q non-matching pattern" "$F" "stale"

F=$(make_memory "stale-ls" "ls /nonexistent/path/xyz123/")
assert_result "ls on missing path" "$F" "stale"

F=$(make_memory "stale-grep-file" "grep -q 'anything' /nonexistent/file.md")
assert_result "grep -q on missing file" "$F" "stale"

# ============================================================
echo ""
echo "=== TIER 2: Regression — valid memories still work ==="

echo ""
echo "--- Real memory files ---"

for memfile in "$MEMORY_DIR"/*.md; do
  [[ "$(basename "$memfile")" == "MEMORY.md" ]] && continue
  name=$(basename "$memfile" .md)
  output=$(bash "$RUNNER" "$memfile" 2>&1)
  result=$(echo "$output" | grep -o '"result":"[^"]*"' | head -1 | cut -d'"' -f4)
  if [[ "$result" == "pass" || "$result" == "skip" ]]; then
    pass "real memory $name → $result"
  else
    fail "real memory $name (expected pass or skip)" "result=$result"
  fi
done

# ============================================================
echo ""
echo "=== TIER 3: Edge cases ==="

echo ""
echo "--- Disallowed commands ---"

F=$(make_memory "edge-curl" "curl http://example.com")
assert_result "curl rejected" "$F" "error"

F=$(make_memory "edge-rm" "rm -rf /tmp/test")
assert_result "rm rejected" "$F" "error"

F=$(make_memory "edge-eval" "eval echo hello")
assert_result "eval rejected" "$F" "error"

F=$(make_memory "edge-cat" "cat /etc/passwd")
assert_result "cat rejected" "$F" "error"

echo ""
echo "--- Shell injection ---"

F=$(make_memory "edge-semicolon" "test -f /tmp/x; rm -rf /")
assert_result "semicolon injection blocked" "$F" "error"

F=$(make_memory "edge-pipe" "test -f /tmp/x | cat /etc/passwd")
assert_result "pipe injection blocked" "$F" "error"

F=$(make_memory "edge-ampersand" "test -f /tmp/x && rm -rf /")
assert_result "ampersand injection blocked" "$F" "error"

F=$(make_memory "edge-backtick" 'test -f `rm -rf /`')
assert_result "backtick injection blocked" "$F" "error"

F=$(make_memory "edge-dollar" 'test -f $(rm -rf /)')
assert_result "dollar-paren injection blocked" "$F" "error"

echo ""
echo "--- No hint (skip) ---"

F=$(make_memory_no_hint "edge-no-hint")
assert_result "no verify_hint → skip" "$F" "skip"

echo ""
echo "--- Missing file ---"

assert_result "nonexistent file → error" "/tmp/nonexistent-memory-xyz123.md" "error"

echo ""
echo "--- No arguments ---"

output=$(bash "$RUNNER" 2>&1)
result=$(echo "$output" | grep -o '"result":"[^"]*"' | head -1 | cut -d'"' -f4)
if [[ "$result" == "error" ]]; then
  pass "no args → error"
else
  fail "no args (expected error)" "result=$result"
fi

echo ""
echo "--- Malformed frontmatter ---"

cat > "$TMPDIR_TEST/edge-malformed.md" << 'ENDMEM'
This file has no frontmatter at all.
Just plain text.
ENDMEM
assert_result "no frontmatter → skip" "$TMPDIR_TEST/edge-malformed.md" "skip"

cat > "$TMPDIR_TEST/edge-empty-hint.md" << 'ENDMEM'
---
name: edge-empty
description: test
metadata:
  type: project
  verify_hint: ""
---
Content.
ENDMEM
assert_result "empty hint string → skip" "$TMPDIR_TEST/edge-empty-hint.md" "skip"

echo ""
echo "--- --update flag ---"

F=$(make_memory "edge-update" "test -d /Users/you/AgentOS")
# Strip any existing verified_at
grep -v verified_at "$F" > "$F.tmp" && mv "$F.tmp" "$F"
bash "$RUNNER" "$F" --update >/dev/null 2>&1
if grep -q 'verified_at:' "$F"; then
  pass "--update writes verified_at on pass"
else
  fail "--update should write verified_at" "field not found"
fi

F2=$(make_memory "edge-update-stale" "test -d /nonexistent/xyz123")
bash "$RUNNER" "$F2" --update >/dev/null 2>&1
if grep -q 'verified_at:' "$F2"; then
  fail "--update should NOT write verified_at on stale" "field was written"
else
  pass "--update does not write verified_at on stale"
fi

# ============================================================
echo ""
echo "=========================================="
echo "Results: $PASS_COUNT passed, $FAIL_COUNT failed"
echo "=========================================="

if [[ "$FAIL_COUNT" -gt 0 ]]; then
  exit 1
else
  echo "All tests passed."
  exit 0
fi
