#!/usr/bin/env bash
# workspace-health.sh — AgentOS workspace entropy radar.
#
# Usage:
#   workspace-health.sh --check
#   workspace-health.sh --write
#   workspace-health.sh --json --check

set -euo pipefail

WORKSPACE="${AGENTOS_WORKSPACE:-/Users/you/AgentOS}"
FRAMEWORK_DIR="${AGENTOS_FRAMEWORK_DIR:-$WORKSPACE/.framework}"
GSD_DIR="$WORKSPACE/.gsd"
HEALTH_DIR="$GSD_DIR/health"
REPORT="$HEALTH_DIR/latest.md"
MODE="check"
FORMAT="text"

BLOCKERS=()
WARNINGS=()
INFOS=()

add_blocker() { BLOCKERS+=("$1"); }
add_warning() { WARNINGS+=("$1"); }
add_info() { INFOS+=("$1"); }

while [ $# -gt 0 ]; do
  case "$1" in
    --check) MODE="check"; shift ;;
    --write) MODE="write"; shift ;;
    --json) FORMAT="json"; shift ;;
    --workspace) WORKSPACE="$2"; FRAMEWORK_DIR="$WORKSPACE/.framework"; GSD_DIR="$WORKSPACE/.gsd"; HEALTH_DIR="$GSD_DIR/health"; REPORT="$HEALTH_DIR/latest.md"; shift 2 ;;
    -h|--help) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "workspace-health: unknown arg $1" >&2; exit 64 ;;
  esac
done

run_check() {
  local label="$1"
  shift
  if "$@" >/tmp/workspace-health-check.out 2>&1; then
    add_info "$label: pass"
  else
    local rc=$?
    local summary
    summary=$(tail -3 /tmp/workspace-health-check.out | tr '\n' ' ' | sed 's/[[:space:]]\+/ /g')
    add_blocker "$label: failed rc=$rc ${summary}"
  fi
  rm -f /tmp/workspace-health-check.out
}

count_git_status() {
  local repo="$1"
  if git -C "$repo" rev-parse --git-dir >/dev/null 2>&1; then
    git -C "$repo" status --short 2>/dev/null | wc -l | tr -d ' '
  else
    echo "nogit"
  fi
}

check_docs_freshness() {
  if [ -f "$WORKSPACE/AGENTS.md" ] && grep -q "SKELETON" "$WORKSPACE/AGENTS.md" 2>/dev/null; then
    add_warning "AGENTS.md still says SKELETON while .gsd/STATE.md records shipped framework slices"
  fi
  [ -f "$GSD_DIR/STATE.md" ] || add_blocker "missing .gsd/STATE.md"
}

check_repo_locations() {
  for repo in AgentOS-development AgentOS-production; do
    local path="$WORKSPACE/$repo"
    if [ ! -d "$path" ]; then
      add_blocker "missing repo directory: $path"
      continue
    fi
    [ -f "$path/CLAUDE.md" ] || add_warning "$repo missing CLAUDE.md"
    [ -d "$path/.claude" ] || add_warning "$repo missing .claude directory"
    [ -f "$path/CONTEXT.md" ] || add_warning "$repo missing CONTEXT.md"
    add_info "$repo git status entries: $(count_git_status "$path")"
  done
}

check_hook_config() {
  [ -f "$WORKSPACE/.Codex/hooks.json" ] || add_warning "missing .Codex/hooks.json"
  [ -f "$WORKSPACE/.codex/hooks.json" ] || add_warning "missing .codex/hooks.json"
  for hook in session-start-repo-identity.sh pre-tool-use-cross-repo-guard.sh pre-tool-use-plan-required.sh transcript-size-monitor.sh; do
    [ -x "$FRAMEWORK_DIR/hooks/$hook" ] || add_blocker "framework hook missing or not executable: $hook"
  done
}

check_git_state() {
  add_info "workspace git status entries: $(count_git_status "$WORKSPACE")"
  if [ -d "$FRAMEWORK_DIR" ]; then
    add_info "framework git status entries: $(count_git_status "$FRAMEWORK_DIR")"
  else
    add_blocker "missing framework dir: $FRAMEWORK_DIR"
  fi
  if [ -f "$WORKSPACE/.gitmodules" ]; then
    add_info "workspace has .gitmodules"
  else
    add_warning "workspace missing .gitmodules"
  fi
}

check_secret_files() {
  local count=0
  for f in "$WORKSPACE"/AgentOS-development/.mcp.json "$WORKSPACE"/AgentOS-production/.mcp.json; do
    [ -f "$f" ] && count=$((count+1))
  done
  if [ "$count" -gt 1 ]; then
    add_warning ".mcp.json exists in both dev and prod; rotate/confirm before remote sharing"
  elif [ "$count" -eq 1 ]; then
    add_info "one .mcp.json present in product repos"
  fi
}

check_memory_layers() {
  if [ -x "$FRAMEWORK_DIR/scripts/memory-atlas.sh" ]; then
    run_check "memory-atlas" "$FRAMEWORK_DIR/scripts/memory-atlas.sh" --check
  else
    add_warning "memory-atlas script missing; S21 may not be installed"
  fi
  if [ -x "$FRAMEWORK_DIR/scripts/agent-audit.sh" ]; then
    run_check "agent-audit" "$FRAMEWORK_DIR/scripts/agent-audit.sh" --check
  else
    add_warning "agent-audit script missing; S22 may not be installed"
  fi
}

run_all_checks() {
  [ -d "$WORKSPACE" ] || add_blocker "workspace missing: $WORKSPACE"
  [ -d "$FRAMEWORK_DIR" ] || add_blocker "framework missing: $FRAMEWORK_DIR"
  [ -d "$GSD_DIR" ] || add_blocker "gsd dir missing: $GSD_DIR"

  if [ -x "$FRAMEWORK_DIR/scripts/audit-framework.sh" ]; then
    run_check "framework-audit" "$FRAMEWORK_DIR/scripts/audit-framework.sh"
  else
    add_blocker "missing executable audit-framework.sh"
  fi

  check_memory_layers
  check_docs_freshness
  check_repo_locations
  check_hook_config
  check_git_state
  check_secret_files
}

write_report() {
  mkdir -p "$HEALTH_DIR"
  local now verdict
  now="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
  if [ ${#BLOCKERS[@]} -gt 0 ]; then verdict="BLOCK"; else verdict="PASS"; fi
  {
    echo "---"
    echo "generated: $now"
    echo "workspace: $WORKSPACE"
    echo "blockers: ${#BLOCKERS[@]}"
    echo "warnings: ${#WARNINGS[@]}"
    echo "---"
    echo ""
    echo "# Workspace Health"
    echo ""
    echo "## Verdict"
    echo ""
    echo "$verdict"
    echo ""
    echo "## Blockers"
    echo ""
    if [ ${#BLOCKERS[@]} -eq 0 ]; then echo "- none"; else for x in "${BLOCKERS[@]}"; do echo "- $x"; done; fi
    echo ""
    echo "## Warnings"
    echo ""
    if [ ${#WARNINGS[@]} -eq 0 ]; then echo "- none"; else for x in "${WARNINGS[@]}"; do echo "- $x"; done; fi
    echo ""
    echo "## Info"
    echo ""
    if [ ${#INFOS[@]} -eq 0 ]; then echo "- none"; else for x in "${INFOS[@]}"; do echo "- $x"; done; fi
  } > "$REPORT"
}

json_array() {
  local first=1
  printf '['
  for x in "$@"; do
    [ $first -eq 0 ] && printf ','
    first=0
    esc=$(printf '%s' "$x" | sed 's/\\/\\\\/g; s/"/\\"/g')
    printf '"%s"' "$esc"
  done
  printf ']'
}

run_all_checks

if [ "$MODE" = "write" ]; then
  write_report
  add_info "wrote report: $REPORT"
fi

if [ "$FORMAT" = "json" ]; then
  printf '{"mode":"%s","blockers":' "$MODE"
  json_array "${BLOCKERS[@]+"${BLOCKERS[@]}"}"
  printf ',"warnings":'
  json_array "${WARNINGS[@]+"${WARNINGS[@]}"}"
  printf ',"info":'
  json_array "${INFOS[@]+"${INFOS[@]}"}"
  printf '}\n'
else
  echo "workspace-health: $MODE"
  echo "workspace: $WORKSPACE"
  echo ""
  echo "blockers:"
  if [ ${#BLOCKERS[@]} -eq 0 ]; then echo "  - none"; else for x in "${BLOCKERS[@]}"; do echo "  - $x"; done; fi
  echo "warnings:"
  if [ ${#WARNINGS[@]} -eq 0 ]; then echo "  - none"; else for x in "${WARNINGS[@]}"; do echo "  - $x"; done; fi
  echo "info:"
  if [ ${#INFOS[@]} -eq 0 ]; then echo "  - none"; else for x in "${INFOS[@]}"; do echo "  - $x"; done; fi
fi

if [ ${#BLOCKERS[@]} -gt 0 ]; then
  exit 2
fi
