#!/usr/bin/env bash
# session-fileback.sh — C3 (lifecycle bundling). File a session's durable finding
# into the knowledge vault's raw/ at session end, with NO manual /kb-ingest step.
#
# Why this exists separately from kb-ingest.sh:
#   - kb-ingest copies a source file byte-for-byte AND writes index/ + summaries/
#     TODO templates that a human must later complete. That manual completion is
#     exactly the step C3 removes.
#   - This filer writes raw/ ONLY (per the C3 correction: the raw/→wiki/ compile
#     runs inside Obsidian, not a hook/CLI), prepends a `sources:` frontmatter
#     array so the page is reachable when Obsidian compiles, supports inline
#     --note text and a --dry-run plan, and is graceful (never errors) so a Stop
#     hook can call it without breaking session close.
#
# Modes (exactly one input):
#   --handoff <path>   file a handoff record (default: newest .gsd/handoffs/*.md)
#   --source  <path>   file an arbitrary finding file
#   --note "<text>"    file inline text (pair with --title)
#
# Flags:
#   --title "<t>"      human title for the raw page (default: derived)
#   --sources "<s>"    extra provenance link(s), comma-separated (URLs or paths)
#   --vault <dir>      vault root (default: $AGENTOS_VAULT or workspace vault)
#   --dry-run          print what would be filed; write nothing
#   --force            re-file even if an identical-content page exists
#
# Output: JSON on stdout {slug, raw_path, note, wiki:"queued for Obsidian"}.
# Exit codes: 0 = filed / already-filed / nothing-to-file / vault-absent (graceful);
#             1 = real usage error (bad args, unreadable source).
set -euo pipefail

MODE=""; SRC=""; NOTE=""; TITLE=""; EXTRA_SOURCES=""
VAULT="${AGENTOS_VAULT:-/Users/you/AgentOS/AgentOS-vault}"
DRY=0; FORCE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --handoff) MODE="handoff"; SRC="${2:-}"; shift 2 ;;
    --source)  MODE="source";  SRC="$2"; shift 2 ;;
    --note)    MODE="note";    NOTE="$2"; shift 2 ;;
    --title)   TITLE="$2"; shift 2 ;;
    --sources) EXTRA_SOURCES="$2"; shift 2 ;;
    --vault)   VAULT="$2"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    --force)   FORCE=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 1 ;;
  esac
done

[ -n "$MODE" ] || { echo "ERROR: one of --handoff / --source / --note required" >&2; exit 1; }

# --- Resolve the content to file + a provenance string ---
PROVENANCE=""
CONTENT=""
case "$MODE" in
  handoff)
    if [ -z "$SRC" ]; then
      # default: newest handoff in the workspace .gsd/handoffs
      HDIR="$(dirname "$VAULT")/.gsd/handoffs"
      [ -d "$HDIR" ] || HDIR="/Users/you/AgentOS/.gsd/handoffs"
      SRC=$(ls -t "$HDIR"/*.md 2>/dev/null | head -1 || true)
    fi
    [ -n "$SRC" ] && [ -f "$SRC" ] || { echo '{"note":"no handoff to file","wiki":"queued for Obsidian"}'; exit 0; }
    PROVENANCE="$SRC"
    [ -z "$TITLE" ] && TITLE="Session record — $(basename "$SRC" .md)"
    CONTENT=$(cat "$SRC")
    ;;
  source)
    [ -n "$SRC" ] || { echo "ERROR: --source needs a path" >&2; exit 1; }
    [ -f "$SRC" ] || { echo "ERROR: source not a file: $SRC" >&2; exit 1; }
    PROVENANCE="$SRC"
    [ -z "$TITLE" ] && TITLE="$(basename "$SRC")"
    CONTENT=$(cat "$SRC")
    ;;
  note)
    [ -n "$NOTE" ] || { echo "ERROR: --note text is empty" >&2; exit 1; }
    [ -z "$TITLE" ] && TITLE="Session finding"
    PROVENANCE="session note ($(date -u +%Y-%m-%dT%H:%M:%SZ))"
    CONTENT="$NOTE"
    ;;
esac

# Nothing meaningful to file → graceful no-op (avoids flooding raw/ with empties).
if [ -z "$(printf '%s' "$CONTENT" | tr -d '[:space:]')" ]; then
  echo '{"note":"empty content, nothing filed","wiki":"queued for Obsidian"}'; exit 0
fi

# --- Vault must be present + writable; if not, graceful skip (hook-safe) ---
if [ ! -d "$VAULT/raw" ] || [ ! -w "$VAULT/raw" ]; then
  echo "{\"note\":\"vault raw/ absent or not writable, skipped: $VAULT\",\"wiki\":\"queued for Obsidian\"}"
  exit 0
fi

command -v shasum >/dev/null 2>&1 || command -v sha256sum >/dev/null 2>&1 || {
  echo '{"note":"no shasum/sha256sum, skipped","wiki":"queued for Obsidian"}'; exit 0; }

# Slug from content hash → idempotent (same finding = same file = no-op).
if command -v shasum >/dev/null 2>&1; then
  HASH=$(printf '%s' "$CONTENT" | shasum -a 256 | awk '{print $1}')
else
  HASH=$(printf '%s' "$CONTENT" | sha256sum | awk '{print $1}')
fi
SLUG="session-${HASH:0:16}"
RAW="$VAULT/raw/${SLUG}.md"
TS=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
CREATED=$(date -u +"%Y-%m-%d")

# Build the frontmatter `sources:` array (the wiki provenance convention).
SOURCES_BLOCK="sources:
  - \"${PROVENANCE}\""
if [ -n "$EXTRA_SOURCES" ]; then
  IFS=',' read -ra ARR <<< "$EXTRA_SOURCES"
  for s in "${ARR[@]}"; do
    s=$(printf '%s' "$s" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')
    [ -n "$s" ] && SOURCES_BLOCK="${SOURCES_BLOCK}
  - \"${s}\""
  done
fi

build_page() {
  printf -- '---\n'
  printf -- 'type: source\n'
  printf -- 'created: %s\n' "$CREATED"
  printf -- 'filed_at: %s\n' "$TS"
  printf -- '%s\n' "$SOURCES_BLOCK"
  printf -- '---\n\n'
  printf -- '# %s\n\n' "$TITLE"
  printf -- '> Filed automatically at session end by session-fileback.sh (C3).\n'
  printf -- '> The raw/ → wiki/ compile is **queued for Obsidian** (karpathywiki plugin), not run here.\n\n'
  printf -- '%s\n' "$CONTENT"
}

if [ "$DRY" -eq 1 ]; then
  echo "--- DRY RUN: would write $RAW ---"
  build_page | head -24
  echo "--- (truncated; $(build_page | wc -l | tr -d ' ') lines total) ---"
  echo "{\"slug\":\"$SLUG\",\"raw_path\":\"$RAW\",\"note\":\"dry-run, nothing written\",\"wiki\":\"queued for Obsidian\"}"
  exit 0
fi

if [ -f "$RAW" ] && [ "$FORCE" -ne 1 ]; then
  echo "{\"slug\":\"$SLUG\",\"raw_path\":\"$RAW\",\"note\":\"already filed (idempotent; --force to overwrite)\",\"wiki\":\"queued for Obsidian\"}"
  exit 0
fi

build_page > "$RAW"
echo "{\"slug\":\"$SLUG\",\"raw_path\":\"$RAW\",\"note\":\"filed\",\"wiki\":\"queued for Obsidian\"}"
