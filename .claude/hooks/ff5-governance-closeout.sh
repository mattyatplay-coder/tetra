#!/usr/bin/env bash
# Stop hook: block an opted-in FF5 session from claiming overall completion
# before its eleven-stage governance ledger passes.

set -euo pipefail

if [ "${FF5_GOVERNANCE_ENFORCE:-}" != "1" ] || [ -z "${FF5_GOVERNANCE_LEDGER:-}" ]; then
  exit 0
fi

ROOT_DIR="${FF5_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
INPUT="$(cat)"
if command -v jq >/dev/null 2>&1; then
  LAST_MESSAGE="$(printf '%s' "$INPUT" | jq -r '.last_assistant_message // ""' 2>/dev/null || true)"
elif command -v node >/dev/null 2>&1; then
  LAST_MESSAGE="$(printf '%s' "$INPUT" | node -e '
let body = "";
process.stdin.on("data", (chunk) => { body += chunk; });
process.stdin.on("end", () => {
  try { process.stdout.write(JSON.parse(body).last_assistant_message || ""); } catch {}
});
' 2>/dev/null || true)"
else
  # Conservatively inspect the raw payload if no JSON parser is available.
  LAST_MESSAGE="$INPUT"
fi

# Do not trap ordinary progress reports. This is deliberately limited to claims
# that the whole task/slice/project is finished or ready.
if ! printf '%s\n' "$LAST_MESSAGE" | grep -Eiq '((task|slice|feature|project|work|implementation)([[:space:]]+(is|was))?[[:space:]]+(done|complete|completed|ready|shipped|finished)|(all|everything)([[:space:]]+(is|was))?[[:space:]]+(done|complete|completed))'; then
  exit 0
fi

if ! "$ROOT_DIR/ff5" governance check --ledger "$FF5_GOVERNANCE_LEDGER" --json >/dev/null 2>&1; then
  printf '%s\n' '{"continue":false,"stopReason":"FF5 governance ledger is incomplete. Run ./ff5 governance check and finish required stages before claiming completion."}'
  exit 0
fi

exit 0
