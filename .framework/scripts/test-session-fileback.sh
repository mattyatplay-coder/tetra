#!/usr/bin/env bash
# test-session-fileback.sh — fixture-driven test for session-fileback.sh (C3).
# Verifies: dry-run shows the plan + writes nothing; a real run files into raw/
# with a `sources:` frontmatter array; idempotent no-op on a second identical run;
# empty content is a graceful no-op; a missing vault is a graceful skip; and the
# wiki compile is explicitly deferred ("queued for Obsidian").
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
FB="$SCRIPT_DIR/session-fileback.sh"
PASS=0; FAIL=0
ok()  { echo "  ok  : $1"; PASS=$((PASS+1)); }
bad() { echo "  FAIL: $1"; FAIL=$((FAIL+1)); }

V=$(mktemp -d)
trap 'rm -rf "$V"' EXIT
mkdir -p "$V/raw"

# --- 1. dry-run: plan shown, nothing written ---
OUT=$(bash "$FB" --note "decision: X beats Y because Z" --title "Test finding" --vault "$V" --dry-run 2>&1)
echo "$OUT" | grep -q 'DRY RUN'                          && ok "dry-run prints a plan"                || bad "dry-run missing plan banner"
echo "$OUT" | grep -q '"note":"dry-run, nothing written"' && ok "dry-run JSON says nothing written"  || bad "dry-run JSON wrong"
[ -z "$(ls -A "$V/raw" 2>/dev/null)" ]                  && ok "dry-run wrote no file"               || bad "dry-run left a file behind"

# --- 2. real run: files into raw/ with a sources: array ---
OUT=$(bash "$FB" --note "decision: X beats Y because Z" --title "Test finding" --sources "https://example.com/spec" --vault "$V" 2>&1)
echo "$OUT" | grep -q '"note":"filed"'                  && ok "real run reports filed"              || bad "real run did not report filed"
RAWFILE=$(ls "$V"/raw/session-*.md 2>/dev/null | head -1)
[ -n "$RAWFILE" ] && [ -f "$RAWFILE" ]                  && ok "raw file created"                    || bad "no raw file created"
grep -q '^sources:' "$RAWFILE" 2>/dev/null              && ok "page has a sources: frontmatter key" || bad "page missing sources: key"
grep -q 'https://example.com/spec' "$RAWFILE" 2>/dev/null && ok "extra --sources link recorded"     || bad "extra source not recorded"
grep -q 'decision: X beats Y' "$RAWFILE" 2>/dev/null    && ok "finding body preserved"              || bad "body not preserved"
grep -qi 'queued for Obsidian' "$RAWFILE" 2>/dev/null   && ok "wiki compile deferred in page"       || bad "page missing Obsidian-deferral note"
echo "$OUT" | grep -q '"wiki":"queued for Obsidian"'    && ok "JSON defers wiki compile"            || bad "JSON missing wiki-deferral"

# --- 3. idempotent: identical content a second time = no-op ---
COUNT_BEFORE=$(ls "$V"/raw/session-*.md 2>/dev/null | wc -l | tr -d ' ')
OUT=$(bash "$FB" --note "decision: X beats Y because Z" --title "Test finding" --sources "https://example.com/spec" --vault "$V" 2>&1)
echo "$OUT" | grep -q 'already filed'                   && ok "second identical run is a no-op"     || bad "second run not idempotent"
COUNT_AFTER=$(ls "$V"/raw/session-*.md 2>/dev/null | wc -l | tr -d ' ')
[ "$COUNT_BEFORE" = "$COUNT_AFTER" ]                    && ok "no duplicate raw file on re-run"     || bad "re-run duplicated the raw file"

# --- 4. empty content = graceful no-op ---
OUT=$(bash "$FB" --note "   " --vault "$V" 2>&1); RC=$?
echo "$OUT" | grep -q 'nothing filed'                   && ok "empty content filed nothing"         || bad "empty content not handled"
[ "$RC" -eq 0 ]                                         && ok "empty content exits 0 (graceful)"    || bad "empty content exit $RC"

# --- 5. missing vault = graceful skip (hook-safe) ---
OUT=$(bash "$FB" --note "real finding" --vault "$V/does-not-exist" 2>&1); RC=$?
echo "$OUT" | grep -qi 'skipped'                        && ok "missing vault skipped gracefully"    || bad "missing vault not graceful"
[ "$RC" -eq 0 ]                                         && ok "missing vault exits 0 (hook-safe)"   || bad "missing vault exit $RC"

# --- 6. handoff mode: files a handoff record ---
HDIR=$(mktemp -d); printf -- '# Handoff\nwhat was done: built C3\n' > "$HDIR/2026-05-31-test.md"
OUT=$(bash "$FB" --handoff "$HDIR/2026-05-31-test.md" --vault "$V" 2>&1)
echo "$OUT" | grep -q '"note":"filed"'                  && ok "handoff mode files a record"         || bad "handoff mode did not file"
ls "$V"/raw/session-*.md 2>/dev/null | xargs grep -l 'built C3' >/dev/null 2>&1 && ok "handoff body preserved" || bad "handoff body not preserved"
rm -rf "$HDIR"

echo ""
echo "session-fileback test: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ] || exit 1
