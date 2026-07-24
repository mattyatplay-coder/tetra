#!/usr/bin/env bash
# vault-lint.sh — lightweight health lint for a karpathy-style Obsidian wiki.
#
# Built around the WIKILINK INBOUND-GRAPH + {{template}} residue, per the
# authoritative schema at <vault>/wiki/schema/config.md (which defines, lines
# 81-86: orphan = no inbound links; missing = [[link]] to a non-existent page;
# stale threshold = 90 days). It does NOT string-match a body `Source:` field —
# pages carry provenance in a frontmatter `sources:` array, not a `Source:` line.
#
# Checks (advisory — this is hygiene, not a gate):
#   1. ORPHAN     — a concepts/ or entities/ page with zero inbound [[links]]
#                   from any other wiki page.
#   2. DANGLING   — a [[concepts/x]] / [[entities/x]] / [[sources/x]] link whose
#                   target page does not exist.
#   3. RESIDUE    — an unresolved {{template}} placeholder left in a page.
#   4. NO-SOURCES — a page with no `sources:` frontmatter field.
#
# Usage:
#   vault-lint.sh [--vault <path>] [--json]
# Default vault: /Users/you/AgentOS/AgentOS-vault
#
# Exit: 0 = clean, 1 = findings (advisory). Never 2 — a lint informs, it doesn't block.
set -euo pipefail

VAULT="${AGENTOS_VAULT_DIR:-/Users/you/AgentOS/AgentOS-vault}"
FORMAT="text"

while [ $# -gt 0 ]; do
  case "$1" in
    --vault) VAULT="$2"; shift 2 ;;
    --json) FORMAT="json"; shift ;;
    -h|--help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "vault-lint: unknown arg $1" >&2; exit 64 ;;
  esac
done

WIKI="$VAULT/wiki"
if [ ! -d "$WIKI" ]; then
  echo "vault-lint: no wiki/ at $WIKI" >&2
  exit 64
fi

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# --- 1. Enumerate linkable pages → slug (path minus wiki/ prefix and .md) -----
# Linkable = everything under wiki/ except schema/. Slug example: concepts/Coefficients
: > "$TMP/pages.txt"   # slug
: > "$TMP/files.txt"   # slug<TAB>fullpath
while IFS= read -r f; do
  case "$f" in */schema/*) continue ;; esac
  slug="${f#"$WIKI"/}"; slug="${slug%.md}"
  printf '%s\n' "$slug" >> "$TMP/pages.txt"
  printf '%s\t%s\n' "$slug" "$f" >> "$TMP/files.txt"
done < <(find "$WIKI" -name '*.md' | sort)

# --- 2. Extract every wikilink → source_slug<TAB>target_slug --------------------
# A link looks like [[concepts/Quality-Cliff|Display]] or [[sources/x.md]].
# Take the chars after [[ up to the first | or ] ; strip a trailing .md.
: > "$TMP/links.txt"
while IFS=$'\t' read -r slug f; do
  while IFS= read -r tgt; do
    [ -z "$tgt" ] && continue
    tgt="${tgt#\[\[}"      # drop leading [[
    tgt="${tgt%.md}"       # drop trailing .md if present
    printf '%s\t%s\n' "$slug" "$tgt" >> "$TMP/links.txt"
  done < <(grep -oE '\[\[[^]|]+' "$f" 2>/dev/null || true)
done < "$TMP/files.txt"

# --- 3. Compute findings with awk ---------------------------------------------
# Orphans: concepts/|entities/ pages never targeted by a DIFFERENT page.
# Dangling: concepts/|entities/|sources/ targets that are not a known page slug.
awk -F'\t' '
  FNR==NR { page[$1]=1; next }                       # pass 1: known page slugs
  {
    src=$1; tgt=$2
    if (tgt != src) inbound[tgt]++                    # inbound link from another page
    if (tgt ~ /^(concepts|entities|sources)\//) {
      if (!(tgt in page)) dangling[src"\t"tgt]=1      # link to a non-existent page
    }
  }
  END {
    for (p in page) {
      if (p ~ /^(concepts|entities)\//) {
        if (!(p in inbound)) print "ORPHAN\t" p
      }
    }
    for (d in dangling) print "DANGLING\t" d
  }
' "$TMP/pages.txt" "$TMP/links.txt" | sort > "$TMP/graph.txt"

# --- 4. Template residue + missing sources ------------------------------------
: > "$TMP/residue.txt"
grep -rlE '\{\{[^}]+\}\}' "$WIKI" --include='*.md' 2>/dev/null \
  | grep -v '/schema/' | sort | sed "s#^$WIKI/##;s#\.md\$##" > "$TMP/residue.txt" || true

: > "$TMP/nosrc.txt"
while IFS=$'\t' read -r slug f; do
  # Only entity/concept pages must cite sources; source pages ARE the source.
  case "$slug" in concepts/*|entities/*) ;; *) continue ;; esac
  # sources: must appear inside the first frontmatter block
  if ! awk '/^---$/{c++; next} c==1 && /^sources:/{found=1} c>=2{exit} END{exit !found}' "$f"; then
    printf '%s\n' "$slug" >> "$TMP/nosrc.txt"
  fi
done < "$TMP/files.txt"

# --- 5. Tally + report --------------------------------------------------------
ORPHANS=$(grep -c '^ORPHAN' "$TMP/graph.txt" || true);   ORPHANS=${ORPHANS:-0}
DANGLING=$(grep -c '^DANGLING' "$TMP/graph.txt" || true); DANGLING=${DANGLING:-0}
RESIDUE=$(wc -l < "$TMP/residue.txt" | tr -d ' ')
NOSRC=$(wc -l < "$TMP/nosrc.txt" | tr -d ' ')
PAGES=$(wc -l < "$TMP/pages.txt" | tr -d ' ')
TOTAL=$((ORPHANS + DANGLING + RESIDUE + NOSRC))

if [ "$FORMAT" = "json" ]; then
  esc() { sed 's/\\/\\\\/g;s/"/\\"/g' | paste -sd, - | sed 's/,/","/g'; }
  printf '{"vault":"%s","pages":%s,"orphans":%s,"dangling":%s,"residue":%s,"no_sources":%s,"findings":%s}\n' \
    "$VAULT" "$PAGES" "$ORPHANS" "$DANGLING" "$RESIDUE" "$NOSRC" "$TOTAL"
else
  echo "vault-lint: $WIKI ($PAGES linkable pages)"
  echo "  orphans:    $ORPHANS (no inbound [[links]])"
  echo "  dangling:   $DANGLING ([[links]] to a missing page)"
  echo "  residue:    $RESIDUE ({{template}} left unresolved)"
  echo "  no-sources: $NOSRC (missing frontmatter sources:)"
  if [ "$TOTAL" -gt 0 ]; then
    echo "  --- findings ---"
    [ "$ORPHANS" -gt 0 ]  && grep '^ORPHAN'   "$TMP/graph.txt" | sed 's/^ORPHAN\t/  orphan:    /'
    [ "$DANGLING" -gt 0 ] && grep '^DANGLING' "$TMP/graph.txt" | sed 's/^DANGLING\t/  dangling:  /;s/\t/ -> /'
    [ "$RESIDUE" -gt 0 ]  && sed 's/^/  residue:   /' "$TMP/residue.txt"
    [ "$NOSRC" -gt 0 ]    && sed 's/^/  no-source: /' "$TMP/nosrc.txt"
  fi
fi

[ "$TOTAL" -eq 0 ] && exit 0 || exit 1
