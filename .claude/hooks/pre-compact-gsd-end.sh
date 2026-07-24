#!/usr/bin/env bash
# PreCompact hook: remind that a handoff-resume.json evidence artifact is
# required when a session is compacted (see workflow/WORKFLOW_SOP.md,
# Required Artifact Schemas: handoff-resume).
# Recreated 2026-07-11 (original was untracked and deleted; behavior
# reconstructed from .claude/hooks/pre-compact.log entries).
DIR="$(cd "$(dirname "$0")" && pwd)"
MSG="PreCompact: compaction imminent — handoff-resume.json is required for this session"
echo "[$(date '+%Y-%m-%d %H:%M:%S')] $MSG" >> "$DIR/pre-compact.log"
echo "$MSG"
exit 0
