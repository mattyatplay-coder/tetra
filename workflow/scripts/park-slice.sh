#!/usr/bin/env bash
# Park (or unpark) a slice so the open-work radar stops listing it, with an
# honest record of why. Never deletes anything.
# Usage: park-slice.sh <slice-id> --reason "<why>" [--unpark]
set -euo pipefail

FF5_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORKSPACE="${AGENTOS_WORKSPACE:-/Users/you/agentos}"

SLICE="${1:-}"; shift || true
REASON=""; UNPARK=0
while [ $# -gt 0 ]; do
  case "$1" in
    --reason) REASON="$2"; shift 2 ;;
    --unpark) UNPARK=1; shift ;;
    *) echo "park-slice: unknown arg $1" >&2; exit 64 ;;
  esac
done
[ -n "$SLICE" ] || { echo "usage: park-slice.sh <slice-id> --reason '<why>' [--unpark]" >&2; exit 64; }
command -v jq >/dev/null 2>&1 || { echo "park-slice: jq required" >&2; exit 127; }

LC=""
for gsd in "$FF5_ROOT/.gsd" "$WORKSPACE/.gsd"; do
  [ -f "$gsd/tasks/$SLICE/lifecycle.json" ] && { LC="$gsd/tasks/$SLICE/lifecycle.json"; break; }
done
[ -n "$LC" ] || { echo "park-slice: no lifecycle.json for '$SLICE' in $FF5_ROOT/.gsd or $WORKSPACE/.gsd" >&2; exit 66; }

if [ "$UNPARK" = 1 ]; then
  jq 'del(.parked)' "$LC" > "$LC.tmp" && mv "$LC.tmp" "$LC"
  echo "unparked: $SLICE ($LC)"
else
  [ -n "$REASON" ] || { echo "park-slice: --reason is required to park (honest ledger)" >&2; exit 64; }
  jq --arg d "$(date +%F)" --arg r "$REASON" '.parked = {date: $d, reason: $r}' "$LC" > "$LC.tmp" && mv "$LC.tmp" "$LC"
  echo "parked: $SLICE ($LC) — $REASON"
fi
