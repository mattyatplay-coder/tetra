#!/usr/bin/env bash
# security-grep.sh — HB11 free SAST layer for security-scan (grep recipes, no paid
# deepsec calls). Catches the AgentOS-specific high-value classes:
#
#   1. UNBOUNDED-SPEND — a GPU/cost-driving count (num_frames, iterations, steps,
#      loops...) taken straight from untrusted input with no clamp. This is the
#      financial-risk class: prompt-relay input → unbounded GPU bill.
#   2. SUPPLY-CHAIN   — a skill/agent/hook that fetches and executes remote code
#      (curl|bash, base64 -d|sh, eval "$(curl ...)").
#   3. CONFIG-IOC     — (with --config-scan) persistence implants in AI-tool config:
#      .claude/, hooks, MCP config, settings.json, LaunchAgents. The PATTERN is
#      stolen from ECC's AI-tool-config IOC sweep; we do NOT hardcode a rot-prone
#      IOC list — we flag the persistence shapes.
#
# Usage:
#   security-grep.sh <file-or-dir> [--config-scan]
# Exit: 0 = clean ; 1 = findings ; 2 = usage error.
set -uo pipefail

TARGET=""; CONFIG_SCAN=0
while [ $# -gt 0 ]; do
  case "$1" in
    --config-scan) CONFIG_SCAN=1; shift ;;
    -*) echo "unknown arg: $1" >&2; exit 2 ;;
    *) TARGET="$1"; shift ;;
  esac
done
[ -n "$TARGET" ] || { echo "usage: security-grep.sh <file-or-dir> [--config-scan]" >&2; exit 2; }
[ -e "$TARGET" ] || { echo "not found: $TARGET" >&2; exit 2; }

FOUND=0
emit() { echo "$1"; FOUND=1; }

# grep recursively, code files only, line-numbered. $1 = ERE pattern.
codegrep() {
  grep -rInE --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' \
    --include='*.mjs' --include='*.cjs' --include='*.py' --include='*.sh' \
    "$1" "$TARGET" 2>/dev/null
}

# ── 1. UNBOUNDED-SPEND ───────────────────────────────────────────────────────
# A cost-count assigned from untrusted input, with NO clamp on the same line.
SPEND_COUNT='num_frames|numFrames|num_inference_steps|inferenceSteps|iterations|n_frames|maxFrames|max_frames|frameCount|loops|num_outputs|numOutputs'
SPEND_INPUT='req\.|request\.|req\[|input\.|input\[|params\.|body\.|argv|os\.environ|process\.env|payload\.'
SPEND_CLAMP='Math\.min|Math\.max|clamp|\bcap\b|MAX_|_MAX|\.slice\(|<=|>=|\|\||\?\?'
while IFS= read -r line; do
  [ -z "$line" ] && continue
  # Drop lines that already clamp.
  printf '%s' "$line" | grep -qE "$SPEND_CLAMP" && continue
  emit "UNBOUNDED-SPEND  $line"
done < <(codegrep "($SPEND_COUNT)[[:space:]]*[:=][^=].*($SPEND_INPUT)")

# Also: a job submission inside an unbounded loop.
while IFS= read -r line; do
  [ -z "$line" ] && continue
  emit "UNBOUNDED-LOOP   $line"
done < <(codegrep "(while[[:space:]]*\((true|1)\)|for[[:space:]]*\(;;\)).*(\.run\(|/run|runpod|\.generate\(|submitJob|createJob)")

# ── 2. SUPPLY-CHAIN (fetch + exec remote code) ───────────────────────────────
while IFS= read -r line; do
  [ -z "$line" ] && continue
  emit "SUPPLY-CHAIN     $line"
done < <(codegrep '(curl|wget)[^|]*\|[[:space:]]*(ba)?sh|base64[[:space:]]+(-d|--decode)[^|]*\|[[:space:]]*(ba)?sh|eval[[:space:]]+"\$\((curl|wget)')

# ── 3. CONFIG-IOC (persistence implants) — opt-in ────────────────────────────
if [ "$CONFIG_SCAN" -eq 1 ]; then
  CFG_PAT='LaunchAgents|LaunchDaemons|crontab|/etc/cron|nohup[[:space:]].*&|(curl|wget)[^|]*\|[[:space:]]*(ba)?sh|base64[[:space:]]+(-d|--decode)[^|]*\|[[:space:]]*(ba)?sh|eval[[:space:]]+"\$\('
  while IFS= read -r line; do
    [ -z "$line" ] && continue
    emit "CONFIG-IOC       $line"
  done < <(grep -rInE "$CFG_PAT" "$TARGET" \
            --include='*.json' --include='*.jsonc' --include='*.sh' \
            --include='*.toml' --include='*.plist' --include='*.md' 2>/dev/null)
fi

if [ "$FOUND" -eq 1 ]; then
  echo "" >&2
  echo "security-grep: findings above are CANDIDATES — verify each (heuristic, may false-positive)." >&2
  exit 1
fi
echo "security-grep: no candidate findings in $TARGET"
exit 0
