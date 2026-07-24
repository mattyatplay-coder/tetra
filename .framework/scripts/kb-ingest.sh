#!/usr/bin/env bash
# kb-ingest.sh — Pillar 7. Lossless ingest of a source file into AgentOS-vault.
#
# Hard rule: NEVER deletes the source. Always copies. Every summary carries a
# `Source: raw/<slug>.<ext>` line — this is enforced by the template here.
#
# Usage:
#   kb-ingest.sh --source <path> [--tags "tag1,tag2"] [--notes "free text"] [--vault <dir>] [--force]
#
# Outputs JSON on stdout: {slug, raw_path, index_path, summary_path}
# Exit codes: 0=ingested or already-exists; 1=error (bad source, vault not writable, etc.)
set -euo pipefail

SOURCE=""
TAGS=""
NOTES=""
VAULT="${AGENTOS_VAULT:-/Users/you/AgentOS/AgentOS-vault}"
FORCE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --source) SOURCE="$2"; shift 2 ;;
    --tags)   TAGS="$2"; shift 2 ;;
    --notes)  NOTES="$2"; shift 2 ;;
    --vault)  VAULT="$2"; shift 2 ;;
    --force)  FORCE=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done

[ -z "$SOURCE" ] && { echo "ERROR: --source required" >&2; exit 1; }
[ -f "$SOURCE" ] || { echo "ERROR: source not a file: $SOURCE" >&2; exit 1; }
[ -d "$VAULT" ] || { echo "ERROR: vault not found: $VAULT" >&2; exit 1; }
for sub in raw index summaries; do
  [ -d "$VAULT/$sub" ] || { echo "ERROR: vault missing $sub/" >&2; exit 1; }
  [ -w "$VAULT/$sub" ] || { echo "ERROR: vault $sub/ not writable" >&2; exit 1; }
done

command -v shasum >/dev/null || command -v sha256sum >/dev/null || \
  { echo "ERROR: need shasum or sha256sum" >&2; exit 1; }

# Hash + slug (16 chars is enough collision avoidance for a personal vault)
if command -v shasum >/dev/null; then
  HASH=$(shasum -a 256 "$SOURCE" | awk '{print $1}')
else
  HASH=$(sha256sum "$SOURCE" | awk '{print $1}')
fi
SLUG="${HASH:0:16}"

SOURCE_REAL=$(cd "$(dirname "$SOURCE")" && pwd -P)/$(basename "$SOURCE")
SOURCE_BASE=$(basename "$SOURCE")
EXT="${SOURCE_BASE##*.}"
[ "$EXT" = "$SOURCE_BASE" ] && EXT="bin"
SIZE=$(wc -c < "$SOURCE" | tr -d ' ')
TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")

RAW="$VAULT/raw/${SLUG}.${EXT}"
INDEX="$VAULT/index/${SLUG}.yaml"
SUMMARY="$VAULT/summaries/${SLUG}.md"

if [ -f "$RAW" ] && [ "$FORCE" -ne 1 ]; then
  # Idempotent: same content already ingested. Emit existing locations.
  jq -n \
    --arg slug "$SLUG" \
    --arg raw "$RAW" \
    --arg index "$INDEX" \
    --arg summary "$SUMMARY" \
    --arg note "already ingested (--force to overwrite)" \
    '{slug:$slug, raw_path:$raw, index_path:$index, summary_path:$summary, note:$note}'
  exit 0
fi

# 1. Copy original to raw/ (this is the immutable artifact)
cp "$SOURCE" "$RAW"

# 2. Index file
{
  echo "slug: $SLUG"
  echo "sha256: $HASH"
  echo "ingest_date: $TS"
  echo "source_path: $SOURCE_REAL"
  echo "source_basename: $SOURCE_BASE"
  echo "ext: $EXT"
  echo "size_bytes: $SIZE"
  if [ -n "$TAGS" ]; then
    echo "tags:"
    IFS=',' read -ra TAG_ARR <<< "$TAGS"
    for t in "${TAG_ARR[@]}"; do
      echo "  - $(echo "$t" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')"
    done
  else
    echo "tags: []"
  fi
  echo "raw_path: raw/${SLUG}.${EXT}"
  echo "summary_path: summaries/${SLUG}.md"
} > "$INDEX"

# 3. Summary template (the Source: line is mandatory and lives here from creation).
{
  echo "---"
  echo "slug: $SLUG"
  echo "source_basename: $SOURCE_BASE"
  echo "ingest_date: $TS"
  if [ -n "$TAGS" ]; then
    echo "tags: [$TAGS]"
  fi
  echo "---"
  echo ""
  echo "# Summary: $SOURCE_BASE"
  echo ""
  echo "Source: raw/${SLUG}.${EXT}"
  echo ""
  if [ -n "$NOTES" ]; then
    echo "## Ingest notes"
    echo ""
    echo "$NOTES"
    echo ""
  fi
  echo "## Summary"
  echo ""
  echo "TODO: write the summary. The original is preserved at \`raw/${SLUG}.${EXT}\` —"
  echo "always cite specific passages by line number rather than restating; the"
  echo "summary should be a navigation aid into the original, not a replacement."
} > "$SUMMARY"

jq -n \
  --arg slug "$SLUG" \
  --arg raw "$RAW" \
  --arg index "$INDEX" \
  --arg summary "$SUMMARY" \
  '{slug:$slug, raw_path:$raw, index_path:$index, summary_path:$summary, note:"ingested"}'
