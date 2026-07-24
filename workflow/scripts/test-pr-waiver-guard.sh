#!/usr/bin/env bash
# Fixture test for pr-waiver-guard.sh — covers block/pass paths + the bypasses
# and false positive found in S103 code review (C2 substring, H1 phrasing,
# H2 -F flag, H3 ledger-spoof).
set -euo pipefail
GUARD="$(cd "$(dirname "$0")" && pwd -P)/pr-waiver-guard.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
fail(){ echo "FAIL: $1" >&2; exit 1; }

run(){ # $1=command-string ; echoes exit code
  printf '{"tool_name":"Bash","tool_input":{"command":%s}}' "$(node -e 'console.log(JSON.stringify(process.argv[1]))' "$1")" \
    | bash "$GUARD" >/dev/null 2>&1 && echo 0 || echo $?
}

# 1. Fabricated waiver claim, no reference -> block
[ "$(run 'gh pr create --title x --body "bughunt waived per CEO approval"')" = "2" ] || fail "unreferenced waiver not blocked"

# 2. Claim WITH ledger path reference -> allow
[ "$(run 'gh pr create --title x --body "bughunt waived per CEO approval; approval reference: .ff5-evidence/S95/session-governance.json stage=review"')" = "0" ] || fail "referenced waiver blocked"

# 3. Plain PR, no waiver language -> allow
[ "$(run 'gh pr create --title x --body "adds trigger coverage tests"')" = "0" ] || fail "plain PR blocked (false positive)"

# 4. Non-gh command containing the words -> allow
[ "$(run 'echo CEO approved everything')" = "0" ] || fail "non-gh command blocked"

# 5. C2 regression: gh pr text as heredoc DATA (not an invocation) -> allow
[ "$(run 'cat > /dev/null <<EOF
gh pr create --body "waived per CEO approval"
EOF')" = "0" ] || fail "substring-in-heredoc false positive (C2)"

# 6. Invocation after && with claim -> block
[ "$(run 'git push && gh pr create --title x --body "stage skipped, CEO approved"')" = "2" ] || fail "chained invocation not caught"

# 7. H2: -F short flag body file with claim -> block
echo "milestone shipped, waived by the user" > "$TMP/body.md"
[ "$(run "gh pr edit 99 -F $TMP/body.md")" = "2" ] || fail "-F body-file claim not blocked (H2)"

# 8. H1: natural phrasing "per CEO sign-off" -> block
[ "$(run 'gh pr create --title x --body "shipped per CEO sign-off"')" = "2" ] || fail "sign-off phrasing bypass (H1)"

# 9. H1: reversed order "approved by Matt" -> block
[ "$(run 'gh pr create --title x --body "review skip approved by Matt"')" = "2" ] || fail "reversed phrasing bypass (H1)"

# 10. H3: bare word "ledger" is NOT evidence -> still block
[ "$(run 'gh pr create --title x --body "CEO approved the waiver, see ledger"')" = "2" ] || fail "bare-ledger spoof accepted (H3)"

# 11. Path-shaped ledger token -> allow
echo "CEO approved; ledger: .ff5-evidence/S95/session-governance.json" > "$TMP/body2.md"
[ "$(run "gh pr edit 99 --body-file $TMP/body2.md")" = "0" ] || fail "path-shaped ledger blocked"

# 12. Malformed hook input -> allow
[ "$(echo not-json | bash "$GUARD" >/dev/null 2>&1; echo $?)" = "0" ] || fail "malformed input not tolerated"

# 13. C1: node absent -> allow (simulate with clamped PATH)
[ "$(printf '{"tool_name":"Bash","tool_input":{"command":"gh pr create --body \"CEO approved\""}}' \
  | env PATH=/usr/bin:/bin sh -c 'command -v node >/dev/null 2>&1 && echo skip || { bash '"$GUARD"' >/dev/null 2>&1; echo $?; }')" != "2" ] || fail "node-absent path blocked (C1)"

# 14. M3: rtk-rewritten form ("rtk gh pr create ...") with claim -> block
[ "$(run 'rtk gh pr create --title x --body "CEO approved the skip"')" = "2" ] || fail "rtk-rewritten form bypass (M3)"

echo "PASS test-pr-waiver-guard (14 cases)"
