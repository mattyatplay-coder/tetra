#!/usr/bin/env bash
# Nightly AutoResearch lane loop (W8): re-run the golden qualification lanes
# against the qualified local fleet, then refresh the aggregate scorecards.
# Keeps model qualification a measured, current number instead of a decaying
# memory — this is how a pending model (e.g. DeepSeek) earns its seat.
#
# Fail-closed: without FF5_ENABLE_LAUNCH=1 every lane runs as a dry-run plan.
# The launchd plist (workflow/templates/com.ff5.nightly-lanes.plist) sets the
# variable — loading the plist IS the CEO's opt-in to live nightly runs.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"
DATE=$(date +%F)
OUT=".ff5-evidence/nightly/$DATE"
mkdir -p "$OUT"
LOG="$OUT/nightly.log"
exec >>"$LOG" 2>&1

echo "=== nightly-lanes $(date) (FF5_ENABLE_LAUNCH=${FF5_ENABLE_LAUNCH:-unset}) ==="
LIVE_FLAG="--dry-run"
[ "${FF5_ENABLE_LAUNCH:-}" = "1" ] && LIVE_FLAG="--non-interactive"

MODELS=$(jq -r '.lane_work.qualified_local_models[]' configs/routes/stage-routing.json)
LANES=$(node workflow/scripts/ff5-runtime.mjs lanes --json | jq -r '.lanes[].id')
[ -n "$MODELS" ] || { echo "FATAL: no qualified local models discovered — refusing to report success"; exit 1; }
[ -n "$LANES" ] || { echo "FATAL: no golden lanes discovered — refusing to report success"; exit 1; }
fails=0
for model in $MODELS; do
  for lane in $LANES; do
    dir="$OUT/$model/$lane"
    mkdir -p "$dir"
    echo "--- $lane x $model ($LIVE_FLAG)"
    if ! node workflow/scripts/ff5-runtime.mjs run-lane "$lane" --model "$model" \
        --evidence-dir "$dir" $LIVE_FLAG --json > "$dir/run.json"; then
      echo "FAIL $lane x $model (see $dir/run.json)"
      fails=$((fails+1))
    fi
  done
done

echo "--- scorecard refresh"
node workflow/scripts/qualify-models.mjs --evidence-root ".ff5-evidence/nightly/$DATE" --json \
  > "$OUT/scorecards.json" || echo "scorecard aggregation reported findings (see $OUT/scorecards.json)"

echo "=== nightly-lanes done: $fails lane failure(s); evidence in $OUT ==="
exit 0
