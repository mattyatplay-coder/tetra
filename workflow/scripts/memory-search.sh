#!/usr/bin/env bash
# FF5 wrapper for .framework/scripts/memory-search.sh.
# Fixes two framework defects without editing the generated .framework mount:
#   1. The framework default CLAUDE_MEMORY_DIR points at a nonexistent path,
#      silently dropping auto-memory from every search. We compute the real
#      per-project memory dir (Claude Code project naming: / and _ become -).
#   2. Missing search roots are silently skipped. We warn loudly instead.
set -euo pipefail

FF5_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PROJ_DIR="${CLAUDE_PROJECT_DIR:-$PWD}"
MEM_DEFAULT="$HOME/.claude/projects/$(printf '%s' "$PROJ_DIR" | tr '/_' '--')/memory"

export CLAUDE_MEMORY_DIR="${CLAUDE_MEMORY_DIR:-$MEM_DEFAULT}"
export AGENTOS_VAULT="${AGENTOS_VAULT:-/Users/you/agentos/agentos-vault}"
export AGENTOS_WORKSPACE="${AGENTOS_WORKSPACE:-/Users/you/agentos}"

[ -d "$CLAUDE_MEMORY_DIR" ] || echo "memory-search WARNING: auto-memory root missing: $CLAUDE_MEMORY_DIR — auto-memory will NOT be searched" >&2
[ -d "$AGENTOS_VAULT" ] || echo "memory-search WARNING: vault root missing: $AGENTOS_VAULT — vault will NOT be searched" >&2

exec bash "$FF5_ROOT/.framework/scripts/memory-search.sh" "$@"
