#!/usr/bin/env bash
# verify-memory-hint.sh — Run a memory file's verify_hint and return structured result.
# Usage: verify-memory-hint.sh <memory-file.md> [--update]
#   --update: write verified_at to the file on pass
# Returns JSON to stdout: {"result":"pass|stale|skip|error","hint":"...","message":"..."}
# Exit codes: 0 always (result is in the JSON, not the exit code)

set -euo pipefail

TIMEOUT_SECONDS=5

die_json() {
  local result="$1" hint="$2" msg="$3"
  printf '{"result":"%s","hint":"%s","message":"%s"}\n' "$result" "$hint" "$msg"
  exit 0
}

if [[ $# -lt 1 ]]; then
  die_json "error" "" "Usage: verify-memory-hint.sh <memory-file.md> [--update]"
fi

MEMORY_FILE="$1"
UPDATE_ON_PASS=false
[[ "${2:-}" == "--update" ]] && UPDATE_ON_PASS=true

if [[ ! -f "$MEMORY_FILE" ]]; then
  die_json "error" "" "File not found: $MEMORY_FILE"
fi

# Extract verify_hint from YAML frontmatter
# Handles both quoted and unquoted values
HINT=""
IN_FRONTMATTER=false
while IFS= read -r line; do
  if [[ "$line" == "---" ]]; then
    if $IN_FRONTMATTER; then
      break
    else
      IN_FRONTMATTER=true
      continue
    fi
  fi
  if $IN_FRONTMATTER; then
    if [[ "$line" =~ ^[[:space:]]*verify_hint:[[:space:]]*(.*) ]]; then
      HINT="${BASH_REMATCH[1]}"
      # Strip surrounding quotes if present
      HINT="${HINT#\"}"
      HINT="${HINT%\"}"
      HINT="${HINT#\'}"
      HINT="${HINT%\'}"
    fi
  fi
done < "$MEMORY_FILE"

if [[ -z "$HINT" ]]; then
  die_json "skip" "" "No verify_hint field"
fi

# Validate hint against allowlist
# Step 1: check command prefix is one of the four allowed patterns
ALLOWED_PREFIX=false
case "$HINT" in
  "test -f "*)  ALLOWED_PREFIX=true ;;
  "test -d "*)  ALLOWED_PREFIX=true ;;
  "grep -q "*)  ALLOWED_PREFIX=true ;;
  "ls "*)       ALLOWED_PREFIX=true ;;
esac

if ! $ALLOWED_PREFIX; then
  die_json "error" "$HINT" "Hint rejected: not in allowlist (test -f, test -d, grep -q, ls)"
fi

# Step 2: reject shell metacharacters that could chain commands
DANGEROUS_CHARS=';|&$`()'
if [[ "$HINT" == *[\;\|\&\$\`\(\)]* ]]; then
  die_json "error" "$HINT" "Hint rejected: contains shell metacharacters"
fi

# Execute the hint with timeout
HINT_OUTPUT=""
HINT_EXIT=0
if command -v gtimeout &>/dev/null; then
  TIMEOUT_CMD="gtimeout"
elif command -v timeout &>/dev/null; then
  TIMEOUT_CMD="timeout"
else
  TIMEOUT_CMD=""
fi

if [[ -n "$TIMEOUT_CMD" ]]; then
  HINT_OUTPUT=$($TIMEOUT_CMD "$TIMEOUT_SECONDS" bash -c "$HINT" 2>&1) || HINT_EXIT=$?
else
  # Fallback: run without timeout on systems that lack both
  HINT_OUTPUT=$(bash -c "$HINT" 2>&1) || HINT_EXIT=$?
fi

# timeout exit code 124 means the command timed out
if [[ "$HINT_EXIT" -eq 124 ]]; then
  die_json "error" "$HINT" "Hint timed out after ${TIMEOUT_SECONDS}s"
fi

if [[ "$HINT_EXIT" -eq 0 ]]; then
  # Update verified_at if --update flag is set
  if $UPDATE_ON_PASS; then
    TODAY=$(date +%Y-%m-%d)
    if grep -q 'verified_at:' "$MEMORY_FILE"; then
      sed -i '' "s/verified_at:.*/verified_at: \"$TODAY\"/" "$MEMORY_FILE"
    else
      # Insert verified_at after the verify_hint line
      sed -i '' "/verify_hint:/a\\
\\  verified_at: \"$TODAY\"" "$MEMORY_FILE"
    fi
  fi
  die_json "pass" "$HINT" "Hint passed"
else
  die_json "stale" "$HINT" "Hint failed (exit $HINT_EXIT)"
fi
