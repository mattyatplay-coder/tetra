#!/usr/bin/env bash
# Focused regression for lifecycle locking: concurrent marks must not corrupt or drop updates.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
TASK_LIFECYCLE="$ROOT_DIR/scripts/task-lifecycle.sh"
WORKSPACE="$(mktemp -d "${TMPDIR:-/tmp}/ff5-lifecycle-locking.XXXXXX")"
SLICE_ID="S-locking-test"

cleanup() {
  rm -rf "$WORKSPACE"
}
trap cleanup EXIT INT TERM

mkdir -p "$WORKSPACE/.gsd/plans"
printf '# Locking test\n' > "$WORKSPACE/.gsd/plans/$SLICE_ID.md"

"$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" --goal "prove lifecycle locking" --init >/dev/null

for stage in intake recall research plan plan_review implementation code_review verification milestone user_review; do
  "$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" \
    --mark --stage "$stage" --status complete \
    --artifact ".gsd/plans/$SLICE_ID.md" \
    --note "$stage complete" &
done
wait

"$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" \
  --mark --stage bughunt --status skipped \
  --artifact ".gsd/plans/$SLICE_ID.md" \
  --note "no UI" \
  --skip-reason "locking test has no UI surface" >/dev/null

jq -e '.schema_version == 1 and .stages.intake.status == "complete"' \
  "$WORKSPACE/.gsd/tasks/$SLICE_ID/lifecycle.json" >/dev/null

artifact_total="$(jq '[.stages[] | (.artifacts // []) | length] | add' "$WORKSPACE/.gsd/tasks/$SLICE_ID/lifecycle.json")"
if [ "$artifact_total" -lt 11 ]; then
  echo "expected at least 11 artifact entries, got $artifact_total" >&2
  exit 1
fi

"$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" --check >/dev/null
"$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" --write >/dev/null

test -f "$WORKSPACE/.gsd/tasks/$SLICE_ID/lifecycle.md"
test ! -e "$WORKSPACE/.gsd/tasks/$SLICE_ID/lifecycle.json.lock"

mkdir "$WORKSPACE/.gsd/tasks/$SLICE_ID/lifecycle.json.lock"
printf '999999\n' > "$WORKSPACE/.gsd/tasks/$SLICE_ID/lifecycle.json.lock/pid"
"$TASK_LIFECYCLE" --workspace "$WORKSPACE" --slice-id "$SLICE_ID" \
  --mark --stage intake --status complete \
  --artifact ".gsd/plans/$SLICE_ID.md" \
  --note "stale lock recovered" >/dev/null

test ! -e "$WORKSPACE/.gsd/tasks/$SLICE_ID/lifecycle.json.lock"
jq -e '.stages.intake.notes | index("stale lock recovered")' \
  "$WORKSPACE/.gsd/tasks/$SLICE_ID/lifecycle.json" >/dev/null

echo "PASS task-lifecycle locking test"
