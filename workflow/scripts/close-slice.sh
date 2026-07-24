#!/usr/bin/env bash
# close-slice.sh — PRE-FLIGHT for FF5 managed-worktree closeout.
# ./ff5 worktrees close already gates active-status, clean-tree, remote-proof,
# and ledger validity (ff5-managed-worktrees.mjs close()); this script catches
# the failures that historically slipped BEFORE that gate:
#   - prettier drift (Format Check bit S90 PR #98)
#   - closing on an unmerged PR
#   - governance stages left incomplete (S85-B/S96 skipped Close entirely)
# It never tears anything down: the final close command is emitted for the CEO.
set -euo pipefail

usage() {
  echo "Usage: close-slice.sh --source-repo <primary-checkout> --slice-id <id>" >&2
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

FF5_ROOT="$(cd "$(dirname "$0")/../.." && pwd -P)"
SOURCE="$(cd "$SOURCE" && pwd -P)"

# Registry record via ./ff5 worktrees status (source of truth; no hash math here).
STATUS_JSON="$("$FF5_ROOT/ff5" worktrees status --target-repo "$SOURCE" --json)"
RECORD="$(printf '%s' "$STATUS_JSON" | node -e '
  const chunks=[];process.stdin.on("data",c=>chunks.push(c)).on("end",()=>{
    const report=JSON.parse(chunks.join(""));
    const rec=(report.uncompleted_tasks||[]).find(t=>t.slice_id===process.argv[1]);
    if(!rec){console.error("no open managed worktree record for slice "+process.argv[1]);process.exit(1);}
    console.log(JSON.stringify(rec));
  });' "$SLICE")"
field() { printf '%s' "$RECORD" | node -e 'const c=[];process.stdin.on("data",d=>c.push(d)).on("end",()=>console.log(JSON.parse(c.join(""))[process.argv[1]]??""));' "$1"; }

WT="$(field worktree_path)"
BRANCH="$(field branch)"
LEDGER="$(field governance_ledger)"
[ -d "$WT" ] || { echo "FAIL: worktree missing: $WT" >&2; exit 1; }
[ -n "$LEDGER" ] && [ -f "$LEDGER" ] || { echo "FAIL: no governance ledger bound for $SLICE (run ./ff5 worktrees bind)" >&2; exit 1; }

# 1. Prettier on files changed vs base (Format Check killer).
BASE_SHA="$(printf '%s' "$STATUS_JSON" | node -e '
  const c=[];process.stdin.on("data",d=>c.push(d)).on("end",()=>{
    const report=JSON.parse(c.join(""));
    const fs=require("fs");
    const reg=JSON.parse(fs.readFileSync(report.registry_path,"utf8"));
    const rec=reg.records.find(r=>r.id===process.argv[1]);
    console.log(rec?rec.base_sha:"");
  });' "$SLICE")"
[ -n "$BASE_SHA" ] || { echo "FAIL: no base_sha in registry for $SLICE" >&2; exit 1; }

CHANGED_LIST="$(mktemp)"
trap 'rm -f "$CHANGED_LIST"' EXIT
for pkg in frontend backend; do
  [ -d "$WT/$pkg" ] || continue
  # -z + xargs -0: filenames with spaces stay intact (BSD xargs supports -0
  # and skips execution entirely on empty input).
  git -C "$WT" diff -z --name-only "$BASE_SHA"..HEAD -- "$pkg" \
    | node -e '
      const c=[];process.stdin.on("data",d=>c.push(d)).on("end",()=>{
        const pkg=process.argv[1];
        const out=c.join("").split("\0").filter(Boolean)
          .filter(f=>/\.(ts|tsx|js|jsx|json|css|md)$/.test(f))
          .map(f=>f.slice(pkg.length+1));
        process.stdout.write(out.join("\0"));
      });' "$pkg" > "$CHANGED_LIST"
  [ -s "$CHANGED_LIST" ] || continue
  (cd "$WT/$pkg" && xargs -0 npx prettier --write --ignore-unknown < "$CHANGED_LIST") >/dev/null
done
if [ -n "$(git -C "$WT" status --porcelain)" ]; then
  echo "STOP: worktree dirty after prettier — commit formatting (and any stray changes) first:" >&2
  git -C "$WT" status --short >&2
  exit 1
fi
echo "ok: prettier clean"

# 2. PR must be MERGED on the managed branch. Print head + url so a renamed
#    PR head is visible instead of silently checking the wrong branch.
PR_JSON="$(cd "$WT" && gh pr view "$BRANCH" --json state,headRefName,url 2>&1)" \
  || { echo "STOP: no PR found for branch $BRANCH — $PR_JSON" >&2; exit 1; }
PR_STATE="$(printf '%s' "$PR_JSON" | node -e 'const c=[];process.stdin.on("data",d=>c.push(d)).on("end",()=>{const p=JSON.parse(c.join(""));console.log(p.state+" "+p.headRefName+" "+p.url);});')"
read -r STATE HEADREF URL <<<"$PR_STATE"
echo "PR: $URL (head $HEADREF, state $STATE)"
[ "$STATE" = "MERGED" ] || { echo "STOP: PR state is $STATE, not MERGED — do not close this slice" >&2; exit 1; }

# 3. Governance stage report — shell out to the source of truth, filter only
#    the expected not-yet-run close-stage blockers. "Close is blocked" is an
#    operator stop signal and must surface. A FAIL with no blockers array is a
#    ledger-level error, never "clean".
CHECK_JSON="$("$FF5_ROOT/ff5" governance check --ledger "$LEDGER" --json || true)"
REMAINING="$(printf '%s' "$CHECK_JSON" | node -e '
  const c=[];process.stdin.on("data",d=>c.push(d)).on("end",()=>{
    let report;
    try{report=JSON.parse(c.join(""));}
    catch(e){console.log("- governance check returned unparseable output: "+c.join("").slice(0,200));return;}
    if(!Array.isArray(report.blockers)){
      console.log("- governance check errored: "+(report.error||"no blockers array in report"));
      return;
    }
    const closeOnly=/^(Close is (pending|in_progress)$|managed worktree )/;
    for(const b of report.blockers) if(!closeOnly.test(b)) console.log("- "+b);
  });')"
if [ -n "$REMAINING" ]; then
  echo "STOP: governance blockers outside Close remain:" >&2
  echo "$REMAINING" >&2
  exit 1
fi
echo "ok: governance stages 1-10 clear (close pending, as expected)"

# 4. Emit the close command — teardown stays a human decision.
cat <<EOF

Pre-flight PASS for $SLICE. To close (CEO confirms acceptance):
  ./ff5 worktrees close --target-repo $SOURCE --slice-id $SLICE \\
    --user-acceptance '<reference to CEO acceptance>' --confirm-teardown --json

Then verify the full ledger (the step S85-B/S96 skipped):
  ./ff5 governance check --ledger $LEDGER
EOF
