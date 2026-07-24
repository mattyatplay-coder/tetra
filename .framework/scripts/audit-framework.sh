#!/usr/bin/env bash
# audit-framework.sh — structural integrity audit of the whole framework.
#
# Aggregates checks across:
#   1. Skills    — delegates to audit-skill.sh --all (frontmatter, sections, refs)
#   2. Agents    — each .framework/agents/<name>/AGENT.md has required frontmatter
#                  (name, description, status; tools is recommended)
#   3. Hooks     — each .framework/hooks/*.sh is executable + has a shebang
#   4. Scripts   — each .framework/scripts/*.sh is executable + has a shebang
#                  (non-.sh files like *.js are inventoried but not checked for +x)
#   5. Manifests — .framework/repos.json is valid JSON
#
# Output: per-category PASS/WARN/FAIL with details, then a single rollup verdict.
#
# Usage:
#   audit-framework.sh           # full report
#   audit-framework.sh --json    # machine-readable
#
# Exit codes:
#   0 — all checks pass
#   1 — warnings only (e.g. recommended-but-missing keys)
#   2 — at least one critical violation (FAIL)
#
# This is S19's test_command and the gate that closes the slice. Run via
# /promote or directly. Per Pillar 9 (framework self-integrity).

set -euo pipefail

FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"
FORMAT="text"
REQUIRE_PDB=1   # HB11: Prompt-Defense Baseline sentinel lint. Default ON since
                # 2026-05-30 — all skills + agents retrofitted, so the standing gate
                # now enforces it. A missing '<!-- pdb:v1 -->' on any SKILL.md /
                # AGENT.md is a FAIL. (--require-pdb kept as an explicit alias.)

while [ $# -gt 0 ]; do
  case "$1" in
    --json) FORMAT="json"; shift ;;
    --require-pdb) REQUIRE_PDB=1; shift ;;
    -h|--help)
      sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) echo "audit-framework: unknown arg $1" >&2; exit 64 ;;
  esac
done

PDB_SENTINEL="<!-- pdb:v1 -->"

[ -d "$FRAMEWORK_DIR" ] || { echo "audit-framework: missing $FRAMEWORK_DIR" >&2; exit 1; }

# Accumulators
PASS_COUNT=0
WARN_COUNT=0
FAIL_COUNT=0
DETAILS=()

note_pass() { PASS_COUNT=$((PASS_COUNT+1)); DETAILS+=("PASS|$1|$2"); }
note_warn() { WARN_COUNT=$((WARN_COUNT+1)); DETAILS+=("WARN|$1|$2"); }
note_fail() { FAIL_COUNT=$((FAIL_COUNT+1)); DETAILS+=("FAIL|$1|$2"); }

# ─── 1. Skills (delegate) ───────────────────────────────────────────────────
AUDIT_SKILL="$FRAMEWORK_DIR/scripts/audit-skill.sh"
if [ -x "$AUDIT_SKILL" ]; then
  SKILL_OUT=$("$AUDIT_SKILL" --all 2>&1 || true)
  SKILL_RC=$?
  SKILL_SUMMARY=$(echo "$SKILL_OUT" | grep -E "^Summary:" | head -1 || echo "Summary: (parse-fail)")
  case "$SKILL_RC" in
    0) note_pass "skills" "$SKILL_SUMMARY" ;;
    1) note_warn "skills" "$SKILL_SUMMARY (warnings)" ;;
    *) note_fail "skills" "$SKILL_SUMMARY (audit-skill rc=$SKILL_RC)" ;;
  esac
else
  note_fail "skills" "audit-skill.sh missing or non-executable at $AUDIT_SKILL"
fi

# ─── 2. Agents ─────────────────────────────────────────────────────────────
AGENTS_DIR="$FRAMEWORK_DIR/agents"
if [ -d "$AGENTS_DIR" ]; then
  for agent_dir in "$AGENTS_DIR"/*/; do
    [ -d "$agent_dir" ] || continue
    agent_name=$(basename "$agent_dir")
    agent_md="$agent_dir/AGENT.md"
    if [ ! -f "$agent_md" ]; then
      note_fail "agent:$agent_name" "missing AGENT.md"
      continue
    fi
    # Extract frontmatter
    fm=$(awk '/^---$/{c++; next} c==1{print} c>=2{exit}' "$agent_md")
    if [ -z "$fm" ]; then
      note_fail "agent:$agent_name" "no frontmatter block"
      continue
    fi
    missing=()
    echo "$fm" | grep -qE "^name:" || missing+=("name")
    echo "$fm" | grep -qE "^description:" || missing+=("description")
    echo "$fm" | grep -qE "^status:" || missing+=("status")
    if [ ${#missing[@]} -gt 0 ]; then
      note_fail "agent:$agent_name" "frontmatter missing: ${missing[*]}"
    elif ! echo "$fm" | grep -qE "^tools:"; then
      note_warn "agent:$agent_name" "frontmatter missing recommended key: tools"
    else
      note_pass "agent:$agent_name" "frontmatter OK"
    fi
  done
else
  note_fail "agents" "directory missing at $AGENTS_DIR"
fi

# ─── 3. Hooks ──────────────────────────────────────────────────────────────
HOOKS_DIR="$FRAMEWORK_DIR/hooks"
if [ -d "$HOOKS_DIR" ]; then
  found_hook=0
  for hook in "$HOOKS_DIR"/*.sh; do
    [ -f "$hook" ] || continue
    found_hook=1
    hook_name=$(basename "$hook")
    if [ ! -x "$hook" ]; then
      note_fail "hook:$hook_name" "not executable (chmod +x)"
      continue
    fi
    first=$(head -1 "$hook")
    if ! echo "$first" | grep -qE "^#!"; then
      note_fail "hook:$hook_name" "missing shebang (first line: $first)"
    else
      note_pass "hook:$hook_name" "executable + shebang"
    fi
  done
  [ "$found_hook" -eq 0 ] && note_warn "hooks" "no *.sh files in $HOOKS_DIR"
else
  note_fail "hooks" "directory missing at $HOOKS_DIR"
fi

# ─── 4. Scripts ────────────────────────────────────────────────────────────
SCRIPTS_DIR="$FRAMEWORK_DIR/scripts"
if [ -d "$SCRIPTS_DIR" ]; then
  for script in "$SCRIPTS_DIR"/*.sh; do
    [ -f "$script" ] || continue
    script_name=$(basename "$script")
    if [ ! -x "$script" ]; then
      note_fail "script:$script_name" "not executable (chmod +x)"
      continue
    fi
    first=$(head -1 "$script")
    if ! echo "$first" | grep -qE "^#!"; then
      note_fail "script:$script_name" "missing shebang (first line: $first)"
    else
      note_pass "script:$script_name" "executable + shebang"
    fi
  done
else
  note_fail "scripts" "directory missing at $SCRIPTS_DIR"
fi

# ─── 5. Manifests ──────────────────────────────────────────────────────────
REPOS_JSON="$FRAMEWORK_DIR/repos.json"
if [ -f "$REPOS_JSON" ]; then
  if command -v jq >/dev/null 2>&1; then
    if jq -e . "$REPOS_JSON" >/dev/null 2>&1; then
      note_pass "manifest:repos.json" "valid JSON"
    else
      note_fail "manifest:repos.json" "invalid JSON"
    fi
  else
    # Fallback: python
    if python3 -c "import json,sys; json.load(open('$REPOS_JSON'))" >/dev/null 2>&1; then
      note_pass "manifest:repos.json" "valid JSON (python-checked)"
    else
      note_fail "manifest:repos.json" "invalid JSON (python-checked)"
    fi
  fi
else
  note_fail "manifest:repos.json" "missing at $REPOS_JSON"
fi

# ─── 6. Prompt-Defense Baseline sentinel (HB11, opt-in via --require-pdb) ─────
# The agent/skill instruction files are the #1 injection surface (prompt-relay
# input + self-authored framework). When --require-pdb is set, every AGENT.md and
# SKILL.md must carry the PDB sentinel; a missing sentinel is a FAIL. Matched by a
# stable sentinel string, NOT a fragile 6-line prose match. Off by default so the
# standing gate (S19 test_command, /promote, workspace-health) stays green while
# files are retrofitted. Source of the prelude: templates/prompt-defense-baseline.md.
if [ "$REQUIRE_PDB" -eq 1 ]; then
  for agent_dir in "$AGENTS_DIR"/*/; do
    [ -d "$agent_dir" ] || continue
    agent_md="$agent_dir/AGENT.md"; [ -f "$agent_md" ] || continue
    if grep -qF "$PDB_SENTINEL" "$agent_md"; then
      note_pass "pdb:agent:$(basename "$agent_dir")" "Prompt-Defense Baseline present"
    else
      note_fail "pdb:agent:$(basename "$agent_dir")" "missing PDB sentinel '$PDB_SENTINEL'"
    fi
  done
  SKILLS_DIR_PDB="$FRAMEWORK_DIR/skills"
  for skill_dir in "$SKILLS_DIR_PDB"/*/; do
    [ -d "$skill_dir" ] || continue
    skill_md="$skill_dir/SKILL.md"; [ -f "$skill_md" ] || continue
    if grep -qF "$PDB_SENTINEL" "$skill_md"; then
      note_pass "pdb:skill:$(basename "$skill_dir")" "Prompt-Defense Baseline present"
    else
      note_fail "pdb:skill:$(basename "$skill_dir")" "missing PDB sentinel '$PDB_SENTINEL'"
    fi
  done
fi

# ─── Output ────────────────────────────────────────────────────────────────
if [ "$FORMAT" = "json" ]; then
  printf '{"summary":{"pass":%d,"warn":%d,"fail":%d},"details":[' \
    "$PASS_COUNT" "$WARN_COUNT" "$FAIL_COUNT"
  first=1
  for d in "${DETAILS[@]}"; do
    IFS='|' read -r verdict cat note <<< "$d"
    [ $first -eq 0 ] && printf ','
    first=0
    printf '{"verdict":"%s","category":"%s","note":"%s"}' "$verdict" "$cat" "$note"
  done
  printf ']}\n'
else
  echo "audit-framework: $FRAMEWORK_DIR"
  echo ""
  printf '%-9s %-30s %s\n' "VERDICT" "CATEGORY" "NOTE"
  echo "--------- ------------------------------ -----------------------------------------"
  for d in "${DETAILS[@]}"; do
    IFS='|' read -r verdict cat note <<< "$d"
    printf '%-9s %-30s %s\n' "$verdict" "$cat" "$note"
  done
  echo ""
  echo "Summary: $PASS_COUNT PASS, $WARN_COUNT WARN, $FAIL_COUNT FAIL"
  echo ""
  if [ "$FAIL_COUNT" -gt 0 ]; then
    echo "Verdict: FAIL — critical violations present. Fix above and re-run."
  elif [ "$WARN_COUNT" -gt 0 ]; then
    echo "Verdict: WARN — non-blocking issues. Framework is functional."
  else
    echo "Verdict: PASS — framework structurally sound."
  fi
fi

# Exit codes
if [ "$FAIL_COUNT" -gt 0 ]; then
  exit 2
elif [ "$WARN_COUNT" -gt 0 ]; then
  exit 1
else
  exit 0
fi
