#!/usr/bin/env bash
# test-vault-lint.sh — fixture-driven test for vault-lint.sh.
# Builds a tiny wiki with a deliberate orphan, dangling link, {{residue}}, and a
# no-sources page; asserts the lint flags each (and a clean wiki passes).
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
LINT="$SCRIPT_DIR/vault-lint.sh"
PASS=0; FAIL=0
ok()   { echo "  ok  : $1"; PASS=$((PASS+1)); }
bad()  { echo "  FAIL: $1"; FAIL=$((FAIL+1)); }

V=$(mktemp -d)
trap 'rm -rf "$V"' EXIT
mkdir -p "$V/wiki/schema" "$V/wiki/concepts" "$V/wiki/entities" "$V/wiki/sources"

# schema present (must be excluded from all checks)
cat > "$V/wiki/schema/config.md" <<'EOF'
---
version: 1
---
# Wiki Schema
EOF

fm() { printf -- '---\ntype: %s\ncreated: 2026-05-30\nsources:\n  - "[[sources/x|x]]"\ntags:\n  - "term"\n---\n\n' "$1"; }

# the source page every entity/concept cites — must exist so [[sources/x]] resolves
printf -- '---\ntype: source\ncreated: 2026-05-30\n---\n\n# Source X\n' > "$V/wiki/sources/x.md"

# index links Hub, Linked, Residue → those have inbound (not orphans)
{ fm concept; printf '# Index\n- [[concepts/Hub|Hub]]\n- [[concepts/Linked|Linked]]\n- [[concepts/Residue|Residue]]\n- [[entities/NoSrc|NoSrc]]\n'; } > "$V/wiki/index.md"

# Hub links Linked + a DANGLING target Ghost (no such page)
{ fm concept; printf '# Hub\n- [[concepts/Linked|Linked]]\n- [[concepts/Ghost|Ghost]]\n'; } > "$V/wiki/concepts/Hub.md"

# Linked: inbound from index+Hub → NOT orphan
{ fm concept; printf '# Linked\nplain page.\n'; } > "$V/wiki/concepts/Linked.md"

# Orphan: nothing links to it → ORPHAN
{ fm concept; printf '# Orphan\nnobody links here.\n'; } > "$V/wiki/concepts/Orphan.md"

# Residue: linked from index (not orphan) but has {{date}} placeholder
{ printf -- '---\ntype: concept\ncreated: 2026-05-30\nupdated: {{date}}\nsources:\n  - "[[sources/x|x]]"\n---\n\n# Residue\n'; } > "$V/wiki/concepts/Residue.md"

# NoSrc: linked from index (not orphan) but NO sources: frontmatter
{ printf -- '---\ntype: entity\ncreated: 2026-05-30\ntags:\n  - "person"\n---\n\n# NoSrc\n'; } > "$V/wiki/entities/NoSrc.md"

OUT="$(bash "$LINT" --vault "$V" 2>&1)"; RC=$?

echo "$OUT" | grep -q '^  orphan:    concepts/Orphan$'        && ok "flags deliberate orphan concepts/Orphan"       || bad "missed orphan concepts/Orphan"
echo "$OUT" | grep -q '^  orphan:    concepts/Linked$'        && bad "wrongly flagged concepts/Linked as orphan"    || ok "concepts/Linked not an orphan (has inbound)"
echo "$OUT" | grep -q 'concepts/Hub -> concepts/Ghost'        && ok "flags dangling Hub -> Ghost"                   || bad "missed dangling Hub -> Ghost"
echo "$OUT" | grep -q '^  residue:   concepts/Residue$'       && ok "flags {{template}} residue in Residue"         || bad "missed residue in Residue"
echo "$OUT" | grep -q '^  no-source: entities/NoSrc$'         && ok "flags missing sources: in NoSrc"               || bad "missed no-sources in NoSrc"
[ "$RC" -eq 1 ]                                                && ok "exit 1 when findings present"                  || bad "exit code $RC (want 1)"

# schema must never be flagged
echo "$OUT" | grep -q 'schema/config'                         && bad "schema/config wrongly linted"                 || ok "schema/config excluded"

# Clean wiki: remove the bad pages + the links that point at them → exit 0
rm "$V/wiki/concepts/Orphan.md" "$V/wiki/concepts/Residue.md" "$V/wiki/entities/NoSrc.md"
{ fm concept; printf '# Index\n- [[concepts/Hub|Hub]]\n- [[concepts/Linked|Linked]]\n'; } > "$V/wiki/index.md"
{ fm concept; printf '# Hub\n- [[concepts/Linked|Linked]]\n'; } > "$V/wiki/concepts/Hub.md"
bash "$LINT" --vault "$V" >/dev/null 2>&1 && ok "clean wiki passes (exit 0)" || bad "clean wiki should pass"

echo ""
echo "vault-lint test: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ] || exit 1
