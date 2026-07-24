#!/usr/bin/env bash
# memory-atlas.sh — compile and check AgentOS's memory atlas.
#
# Read-only by default unless --write is provided.
#
# Usage:
#   memory-atlas.sh --check
#   memory-atlas.sh --write
#   memory-atlas.sh --json --check

set -euo pipefail

WORKSPACE="${AGENTOS_WORKSPACE:-/Users/you/AgentOS}"
FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-$WORKSPACE/.framework}"
VAULT="${AGENTOS_VAULT:-$WORKSPACE/AgentOS-vault}"
GSD_DIR="$WORKSPACE/.gsd"
MODE="check"
FORMAT="text"

while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE="check"; shift ;;
    --write) MODE="write"; shift ;;
    --json) FORMAT="json"; shift ;;
    --workspace) WORKSPACE="$2"; FRAMEWORK_DIR="$WORKSPACE/.framework"; GSD_DIR="$WORKSPACE/.gsd"; shift 2 ;;
    --vault) VAULT="$2"; shift 2 ;;
    -h|--help) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "memory-atlas: unknown arg $1" >&2; exit 64 ;;
  esac
done

BUNDLES_DIR="$GSD_DIR/memory-bundles"
ATLAS_DIR="$VAULT/atlas"
ATLAS_INDEX="$ATLAS_DIR/index.md"
STATE_FILE="$GSD_DIR/STATE.md"
NOW="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"

ISSUES=()
WARNINGS=()

add_issue() { ISSUES+=("$1"); }
add_warning() { WARNINGS+=("$1"); }

require_file() {
  [ -f "$1" ] || add_issue "missing file: $1"
}

require_dir() {
  [ -d "$1" ] || add_issue "missing dir: $1"
}

latest_handoff() {
  find "$GSD_DIR/handoffs" -maxdepth 1 -type f -name '*.md' 2>/dev/null | sort | tail -1
}

count_files() {
  local dir="$1"
  local pattern="$2"
  find "$dir" -maxdepth 1 -type f -name "$pattern" ! -name ".gitkeep" 2>/dev/null | wc -l | tr -d ' '
}

tag_table() {
  local index_dir="$VAULT/index"
  [ -d "$index_dir" ] || return 0
  awk '
    /^[[:space:]]*-[[:space:]]*/ {
      tag=$0
      sub(/^[[:space:]]*-[[:space:]]*/, "", tag)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", tag)
      if (tag != "") print tag
    }
  ' "$index_dir"/*.yaml 2>/dev/null | sort | uniq -c | sort -nr | head -25
}

summary_source_check() {
  local summaries="$VAULT/summaries"
  [ -d "$summaries" ] || return 0
  local missing
  missing=$(grep -L "^Source: raw/" "$summaries"/*.md 2>/dev/null || true)
  if [ -n "$missing" ]; then
    while IFS= read -r f; do
      [ -n "$f" ] && add_issue "summary missing Source: raw/ line: $f"
    done <<< "$missing"
  fi
}

write_bundle() {
  local bundle_id="$1"
  local title="$2"
  local risk="$3"
  local purpose="$4"
  local triggers="$5"
  local context="$6"
  local sources="$7"
  local open_questions="$8"
  local out="$BUNDLES_DIR/${bundle_id}.bundle.md"

  cat > "$out" <<EOF
---
bundle_id: ${bundle_id}
title: ${title}
last_compiled: ${NOW}
staleness_risk: ${risk}
retrieval_contract: ${bundle_id}
source_refs:
$(printf '%s\n' "$sources" | sed '/^$/d; s/^/  - /')
---

# ${title}

## Purpose

${purpose}

## Use When

$(printf '%s\n' "$triggers" | sed '/^$/d; s/^/- /')

## Do Not Use When

- The question is about exact code behavior; use source search first.
- The bundle's source map points to stale or missing files.

## Operating Context

${context}

## Source Map

$(printf '%s\n' "$sources" | sed '/^$/d; s/^/- /')

## Freshness

- \`last_verified\`: ${NOW}
- \`staleness_risk\`: ${risk}
- \`superseded_by\`: none

## Open Questions

$(printf '%s\n' "$open_questions" | sed '/^$/d; s/^/- /')
EOF
}

write_atlas() {
  mkdir -p "$BUNDLES_DIR" "$ATLAS_DIR"

  local handoff
  handoff="$(latest_handoff || true)"
  [ -n "$handoff" ] || handoff="$GSD_DIR/handoffs/"

  write_bundle \
    "agentic-os" \
    "Agentic OS Operating Context" \
    "medium" \
    "A compact map of the AgentOS framework, current slice loop, and authoritative state sources." \
    $'planning framework work\nchecking how the OS is wired\nonboarding a new agent session' \
    $'The framework source is `.framework/`; `.gsd/STATE.md` is the slice source of truth; `.framework/docs/FRAMEWORK_OVERVIEW.md` explains pillars and memory; `/auto-slice` is the end-to-end loop; the latest handoff is the best short current-state read.' \
    $'`.gsd/STATE.md` — authoritative slice history and status\n`.framework/README.md` — concise framework architecture\n`.framework/docs/FRAMEWORK_OVERVIEW.md` — pillars, memory stores, workflow map\n`'"$handoff"$'` — latest session handoff' \
    $'Codex parity is still not fully validated.\nPillars 2 and 4 remain partial.'

  write_bundle \
    "security-hardening" \
    "Security Hardening Context" \
    "high" \
    "Known security scan outcomes, closed criticals, and deferred hardening work." \
    $'working on backend route security\nplanning pre-launch hardening\nreviewing deepsec findings' \
    $'S11-S15 closed the original deepsec criticals and several high findings across catalog, audio, export, gpu, and stagecraft routes. Remaining findings should be refreshed before fixing because product code may have drifted.' \
    $'`.gsd/STATE.md` — S11-S15 security status and deferred list\n`AgentOS-production/.deepsec/data/AgentOS-production/reports/report.md` — original detailed report if present\n`.framework/skills/security-scan/SKILL.md` — two-layer SAST/DAST workflow' \
    $'Re-run deepsec on final route set before launch.\nDecide whether deepsec diff scans belong in CI.'

  write_bundle \
    "dev-prod-drift" \
    "Dev Prod Drift Context" \
    "medium" \
    "Current operating context for dev/prod mirroring and drift alignment." \
    $'mirroring changes between repos\nchecking package drift\nplanning promotion from dev to prod' \
    $'Dev and prod are separate repos under `/AgentOS/`. `/mirror-status` quantifies drift, `/mirror` applies controlled patches, and S20 validated backend package alignment through `/auto-slice`.' \
    $'`.gsd/STATE.md` — S06, S07, S20 migration and drift notes\n`.framework/skills/mirror/SKILL.md` — mirror recipe\n`.framework/skills/mirror-status/SKILL.md` — drift report recipe\n`.framework/repos.json` — repo roles and shared writable paths' \
    $'Confirm live sessions from new dev/prod locations.\nDecide when to archive Workspace originals.'

  write_bundle \
    "model-research" \
    "Model Research Context" \
    "medium" \
    "Recall map for local model, Gemma, MTP drafter, and perception-adapter research." \
    $'choosing local model strategy\nreviewing Gemma notes\nplanning perception adapter work' \
    $'The vault contains model-card summaries with raw artifacts preserved. Use summaries first, then raw cards only for exact claims or configuration details.' \
    $'`AgentOS-vault/summaries/` — model research summaries\n`AgentOS-vault/index/` — tags, raw paths, and source metadata\n`AgentOS-vault/raw/` — immutable source artifacts' \
    $'Measure actual speedups on AgentOS workloads before choosing serving stack.\nCheck whether vLLM or SGLang supports the chosen speculative decoding path.'

  {
    echo "# AgentOS Memory Atlas"
    echo ""
    echo "Compiled: ${NOW}"
    echo ""
    echo "The atlas is the map, not the memory itself. Read a bundle first, then"
    echo "follow its source map only when exact evidence is needed."
    echo ""
    echo "## Retrieval Order"
    echo ""
    echo "1. Hot context: AGENTS/CLAUDE, CONTEXT.md, STATE digest, active plan."
    echo "2. Atlas: this file and one relevant bundle."
    echo "3. Warm search: \`/memory-search <keyword>\` for additional notes."
    echo "4. Cold evidence: raw vault artifacts only by explicit source reference."
    echo ""
    echo "## Bundles"
    echo ""
    for b in "$BUNDLES_DIR"/*.bundle.md; do
      [ -f "$b" ] || continue
      echo "- \`${b#$WORKSPACE/}\`"
    done
    echo ""
    echo "## Vault Counts"
    echo ""
    echo "- raw artifacts: $(count_files "$VAULT/raw" '*')"
    echo "- index files: $(count_files "$VAULT/index" '*.yaml')"
    echo "- summaries: $(count_files "$VAULT/summaries" '*.md')"
    echo ""
    echo "## Top Tags"
    echo ""
    tag_table | while read -r count tag; do
      [ -n "${tag:-}" ] && echo "- ${tag}: ${count}"
    done
    echo ""
    echo "## Retrieval Contracts"
    echo ""
    echo "Template: \`.framework/templates/retrieval-contract.yaml\`"
    echo ""
    echo "Current contract targets:"
    echo "- research"
    echo "- plan"
    echo "- code-review"
    echo "- promote"
    echo "- handoff"
  } > "$ATLAS_INDEX"
}

check_atlas() {
  require_dir "$WORKSPACE"
  require_dir "$FRAMEWORK_DIR"
  require_dir "$GSD_DIR"
  require_dir "$VAULT"
  require_dir "$VAULT/raw"
  require_dir "$VAULT/index"
  require_dir "$VAULT/summaries"
  require_dir "$ATLAS_DIR"
  require_dir "$BUNDLES_DIR"
  require_file "$FRAMEWORK_DIR/templates/memory-bundle.md"
  require_file "$FRAMEWORK_DIR/templates/retrieval-contract.yaml"
  require_file "$ATLAS_INDEX"
  require_file "$STATE_FILE"

  summary_source_check

  for expected in agentic-os security-hardening dev-prod-drift model-research; do
    local bundle="$BUNDLES_DIR/${expected}.bundle.md"
    require_file "$bundle"
    if [ -f "$bundle" ]; then
      grep -q "^## Source Map" "$bundle" || add_issue "bundle missing Source Map: $bundle"
      grep -q "^staleness_risk:" "$bundle" || add_issue "bundle missing staleness_risk: $bundle"
      grep -q "source_refs:" "$bundle" || add_issue "bundle missing source_refs: $bundle"
    fi
  done

  if [ -f "$WORKSPACE/AGENTS.md" ] && grep -q "SKELETON" "$WORKSPACE/AGENTS.md"; then
    add_warning "AGENTS.md still says SKELETON; STATE.md/handoffs are newer authority"
  fi
}

if [ "$MODE" = "write" ]; then
  write_atlas
fi

check_atlas

if [ "$FORMAT" = "json" ]; then
  printf '{"mode":"%s","issues":[' "$MODE"
  first=1
  for i in "${ISSUES[@]+"${ISSUES[@]}"}"; do
    [ $first -eq 0 ] && printf ','
    first=0
    esc=$(printf '%s' "$i" | sed 's/\\/\\\\/g; s/"/\\"/g')
    printf '"%s"' "$esc"
  done
  printf '],"warnings":['
  first=1
  for w in "${WARNINGS[@]+"${WARNINGS[@]}"}"; do
    [ $first -eq 0 ] && printf ','
    first=0
    esc=$(printf '%s' "$w" | sed 's/\\/\\\\/g; s/"/\\"/g')
    printf '"%s"' "$esc"
  done
  printf ']}\n'
else
  echo "memory-atlas: $MODE"
  echo "workspace: $WORKSPACE"
  echo "vault:     $VAULT"
  echo ""
  if [ ${#ISSUES[@]} -eq 0 ]; then
    echo "issues:   none"
  else
    echo "issues:"
    for i in "${ISSUES[@]}"; do echo "  - $i"; done
  fi
  if [ ${#WARNINGS[@]} -eq 0 ]; then
    echo "warnings: none"
  else
    echo "warnings:"
    for w in "${WARNINGS[@]}"; do echo "  - $w"; done
  fi
fi

if [ ${#ISSUES[@]} -gt 0 ]; then
  exit 2
fi
