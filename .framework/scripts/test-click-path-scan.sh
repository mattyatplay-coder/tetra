#!/usr/bin/env bash
# test-click-path-scan.sh — fixture test for click-path-scan.sh (HB8).
# Fixtures use the REAL Zustand action names verified in AgentOS-development
# frontend stores (setActiveMode/setViewMode/selectLayer/resetGeneration/reset),
# not fabricated ones. Asserts the planted silent-reset is flagged and that a
# clean handler (set + reset separated by a handler boundary) is not.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SCAN="$SCRIPT_DIR/click-path-scan.sh"
PASS=0; FAIL=0
ok()  { echo "  ok  : $1"; PASS=$((PASS+1)); }
bad() { echo "  FAIL: $1"; FAIL=$((FAIL+1)); }

D=$(mktemp -d)
trap 'rm -rf "$D"' EXIT

# --- BUGGY component: setActiveMode immediately undone by resetGeneration ---
cat > "$D/Buggy.tsx" <<'EOF'
import { useUIStore, useGenerationStore } from '@/lib/stores'

export function ModeSwitch() {
  const setActiveMode = useUIStore((s) => s.setActiveMode)
  const resetGeneration = useGenerationStore((s) => s.resetGeneration)

  const onPickEdit = () => {
    setActiveMode('edit')
    resetGeneration()        // silently throws away the mode just set
  }

  return <button onClick={onPickEdit}>Edit</button>
}
EOF

# --- CLEAN component: a setter and a reset, but in SEPARATE handlers ---
cat > "$D/Clean.tsx" <<'EOF'
import { useUIStore, useGenerationStore } from '@/lib/stores'

export function Toolbar() {
  const setViewMode = useUIStore((s) => s.setViewMode)
  const resetGeneration = useGenerationStore((s) => s.resetGeneration)

  const onView = () => {
    setViewMode('grid')
  }

  const onClear = () => {
    resetGeneration()
  }

  return null
}
EOF

# 1. buggy file: flagged, exit 1
OUT=$(bash "$SCAN" "$D/Buggy.tsx" 2>&1); RC=$?
echo "$OUT" | grep -q 'Buggy.tsx'                  && ok "flags the buggy file"                 || bad "missed buggy file"
echo "$OUT" | grep -qi 'set.*reset within'         && ok "names the set→reset pattern"          || bad "did not name the pattern"
echo "$OUT" | grep -q 'setActiveMode'              && ok "shows the real setter (setActiveMode)" || bad "setter not shown"
echo "$OUT" | grep -q 'resetGeneration'            && ok "shows the real reset (resetGeneration)" || bad "reset not shown"
[ "$RC" -eq 1 ]                                    && ok "exit 1 when a finding exists"          || bad "exit $RC (want 1)"

# 2. clean file: NOT flagged, exit 0
OUT=$(bash "$SCAN" "$D/Clean.tsx" 2>&1); RC=$?
[ -z "$OUT" ]                                      && ok "clean file produces no findings"      || bad "false positive on clean file: $OUT"
[ "$RC" -eq 0 ]                                    && ok "exit 0 when clean"                     || bad "exit $RC (want 0)"

# 3. directory scan: finds the buggy one among both
OUT=$(bash "$SCAN" "$D" 2>&1); RC=$?
echo "$OUT" | grep -q 'Buggy.tsx'                  && ok "dir scan finds the buggy file"        || bad "dir scan missed buggy"
echo "$OUT" | grep -q 'Clean.tsx'                  && bad "dir scan false-positived Clean"      || ok "dir scan leaves clean file alone"
[ "$RC" -eq 1 ]                                    && ok "dir scan exit 1 (findings present)"    || bad "dir scan exit $RC (want 1)"

# 4. window flag respected: a 20-line gap is not flagged at default window
cat > "$D/FarApart.tsx" <<'EOF'
export function Far() {
  const onClick = () => {
    setActiveMode('edit')
    const a = 1
    const b = 2
    const c = 3
    const d = 4
    const e = 5
    const f = 6
    const g = 7
    resetGeneration()
  }
}
EOF
bash "$SCAN" "$D/FarApart.tsx" >/dev/null 2>&1 && ok "far-apart not flagged (outside window)" || bad "far-apart wrongly flagged at default window"

echo ""
echo "click-path-scan test: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ] || exit 1
