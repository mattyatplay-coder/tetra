#!/usr/bin/env bash
# context-init.sh — generate a first-draft CONTEXT.md for a repo by
# analyzing its actual structure. The output is a SCAFFOLD; humans (and
# agents) edit it to fill in the "what NOT to do" rules and team-specific
# wisdom that can't be inferred from code.
#
# Usage:
#   context-init.sh <repo-path>            # writes <repo-path>/CONTEXT.md
#   context-init.sh <repo-path> --stdout   # print to stdout
#   context-init.sh <repo-path> --force    # overwrite existing CONTEXT.md
#
# Source: this is the bootstrap that closes the "every new repo needs a
# CONTEXT.md" loop. Without this, the per-repo lingua franca depends on
# manual authorship (mattpocock's pattern). With this, you get 80% of the
# content for free and edit the rest.

set -euo pipefail

REPO=""
TO_STDOUT=0
FORCE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --stdout) TO_STDOUT=1; shift ;;
    --force) FORCE=1; shift ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) echo "context-init: unknown flag $1" >&2; exit 64 ;;
    *) REPO="$1"; shift ;;
  esac
done

if [ -z "$REPO" ] || [ ! -d "$REPO" ]; then
  echo "context-init: expected <repo-path> as first arg" >&2
  exit 64
fi

REPO_REAL=$(cd "$REPO" && pwd -P)
REPO_NAME=$(basename "$REPO_REAL")
OUT="$REPO_REAL/CONTEXT.md"

if [ -f "$OUT" ] && [ "$FORCE" -ne 1 ] && [ "$TO_STDOUT" -ne 1 ]; then
  echo "context-init: $OUT already exists. Pass --force to overwrite or --stdout to preview." >&2
  exit 1
fi

# Analysis: detect stack, structure, key files
detect_stack() {
  local stack=()
  [ -f "$REPO_REAL/package.json" ] && stack+=("Node/JavaScript")
  [ -f "$REPO_REAL/tsconfig.json" ] && stack+=("TypeScript")
  [ -f "$REPO_REAL/next.config.js" ] || [ -f "$REPO_REAL/next.config.ts" ] || [ -f "$REPO_REAL/next.config.mjs" ] && stack+=("Next.js")
  [ -d "$REPO_REAL/frontend" ] && [ -f "$REPO_REAL/frontend/package.json" ] && stack+=("Frontend (Next.js)")
  [ -d "$REPO_REAL/backend" ] && [ -f "$REPO_REAL/backend/package.json" ] && stack+=("Backend (Express/Node)")
  [ -f "$REPO_REAL/backend/prisma/schema.prisma" ] && stack+=("Prisma ORM")
  [ -d "$REPO_REAL/gpu-worker" ] && stack+=("GPU worker (Python)")
  [ -f "$REPO_REAL/pyproject.toml" ] || [ -f "$REPO_REAL/requirements.txt" ] && stack+=("Python")
  [ -f "$REPO_REAL/Cargo.toml" ] && stack+=("Rust")
  [ -f "$REPO_REAL/go.mod" ] && stack+=("Go")
  [ -f "$REPO_REAL/Gemfile" ] && stack+=("Ruby")

  if [ ${#stack[@]} -eq 0 ]; then
    echo "  - (unable to detect stack from files — fill in manually)"
  else
    for s in "${stack[@]}"; do
      echo "  - $s"
    done
  fi
}

detect_layout() {
  local depth=2
  cd "$REPO_REAL"
  find . -maxdepth $depth -type d \
    -not -path './.*' \
    -not -path '*/node_modules*' \
    -not -path '*/.next*' \
    -not -path '*/dist*' \
    -not -path '*/build*' \
    -not -path '*/coverage*' \
    -not -path '*/.git*' 2>/dev/null | \
    sort | head -30
}

detect_active_repo() {
  local active=""
  if git -C "$REPO_REAL" rev-parse --git-dir >/dev/null 2>&1; then
    active=$(git -C "$REPO_REAL" remote get-url origin 2>/dev/null || echo "(no remote)")
  fi
  echo "$active"
}

detect_key_files() {
  local found=()
  for candidate in \
    "package.json" "tsconfig.json" "backend/prisma/schema.prisma" \
    "frontend/src/lib/ModelRegistry.ts" "backend/src/services/gpu/GPUWorkerClient.ts" \
    "CLAUDE.md" "AGENTS.md" "README.md" "Dockerfile" \
    "frontend/next.config.js" "frontend/next.config.ts" \
    "render.yaml" "vercel.json"; do
    [ -f "$REPO_REAL/$candidate" ] && found+=("$candidate")
  done
  if [ ${#found[@]} -eq 0 ]; then
    echo "  - (no canonical key files detected)"
  else
    for f in "${found[@]}"; do
      echo "  - \`$f\`"
    done
  fi
}

STACK_BLOCK=$(detect_stack)
LAYOUT_BLOCK=$(detect_layout | sed 's/^/  /')
KEY_BLOCK=$(detect_key_files)
GIT_REMOTE=$(detect_active_repo)
TODAY=$(date -u +%Y-%m-%d)

TEMPLATE_FILE=$(mktemp)
trap 'rm -f "$TEMPLATE_FILE"' EXIT
cat > "$TEMPLATE_FILE" <<'HEREDOC_START'
# CONTEXT.md — __REPO_NAME__

> The lingua franca for this repo. Every agent reads this before touching code.
> Auto-scaffolded by `.framework/scripts/context-init.sh` on __TODAY__.
> **EDIT this file** to add the rules and wisdom an agent can't infer from code.

## What this repo is

(One paragraph: what is this repo for? Who uses it? What does it ship?)

Auto-detected git remote: __GIT_REMOTE__

## Stack

__STACK_BLOCK__

## Where things live

```
__LAYOUT_BLOCK__
```

## Key files

__KEY_BLOCK__

## Hard rules (NEVER violate)

> Fill in. Examples (copy from sibling repo's CONTEXT.md if relevant):
> - Never delete or rename exported functions — add new ones, deprecate old.
> - Never change API response shapes — add fields only.
> - Never rename/retype Prisma fields — add new fields, migrate, then deprecate.
> - Never commit directly to `main` — all changes via PR.

## Hard rules (build / runtime)

> Fill in. Examples:
> - `tsc --noEmit` is the canonical type check.
> - Docker builds require `--platform linux/amd64` for RunPod.
> - Dev proxy hardcodes 30s timeout on `/api/*` rewrites.

## What NOT to do (debugging)

> Fill in. Examples:
> - Don't change code speculatively — every edit traces back to a confirmed diagnostic.
> - Don't reach for complex causes first — exhaust simple ones (disk space, env vars, wrong param names).
> - Don't keep trying the same approach after 2 failures — step back, reassess root cause.

## Mirror rules (if multi-repo)

> If this repo has a sibling repo (e.g., dev ↔ prod), list which paths
> mirror by default vs stay local. Run `/mirror-status` periodically to
> detect drift.

## When you're done with a change

1. (project-specific verification commands)
2. (mirror policy)
3. Update slice plan SUMMARY section.
4. Commit on a branch matching the slice ID.
5. Run `/promote <slice-id>` for the reality-check gate.

## Memory references

> List key memory entries this repo should always have in mind:
> - `feedback_dont_ask_what_you_can_do` — decide and act when you have enough context
> - (others)

---

**Scaffold notes:** This file was auto-generated to give a starting point.
The hard rules and project-specific wisdom MUST be filled in by a human or
agent that has working context. Without those, the file is hollow.
HEREDOC_START

# Read template, substitute placeholders
CONTENT=$(cat "$TEMPLATE_FILE")
CONTENT="${CONTENT//__REPO_NAME__/$REPO_NAME}"
CONTENT="${CONTENT//__TODAY__/$TODAY}"
CONTENT="${CONTENT//__GIT_REMOTE__/${GIT_REMOTE:-(no remote)}}"
CONTENT="${CONTENT//__STACK_BLOCK__/$STACK_BLOCK}"
CONTENT="${CONTENT//__LAYOUT_BLOCK__/$LAYOUT_BLOCK}"
CONTENT="${CONTENT//__KEY_BLOCK__/$KEY_BLOCK}"

if [ "$TO_STDOUT" = "1" ]; then
  echo "$CONTENT"
else
  echo "$CONTENT" > "$OUT"
  echo "context-init: wrote $OUT"
  echo "Next: edit the file to fill in 'Hard rules' and 'What NOT to do'."
fi
