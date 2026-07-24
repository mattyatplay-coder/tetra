# Memory verification (workspace-level)

Auto-loaded from `.claude/rules/` for every workspace session (no `paths:` frontmatter →
launch-time). The verify-on-read protocol + recall-weighting rules that keep stored
memories honest. The machinery already ships in `.framework/scripts/`
(`verify-memory-hint.sh`, `memory-search.sh`) — this file is the rule that governs it.
This is the single source; the workspace `CLAUDE.md` may summarize it but must not diverge.

## verify-on-read

Memory files may carry `verified_at` and `verify_hint` in their frontmatter metadata.
These enable staleness detection before a memory is cited as current fact. Treat
vault/atlas/memory as **hearsay until verified**.

### Protocol

When a memory is about to influence a decision or recommendation:

1. If the memory has a `verify_hint`, run it before citing:
   `bash .framework/scripts/verify-memory-hint.sh <memory-file.md>`
2. `pass` — cite normally.
3. `stale` — do NOT cite the memory's content as current fact. Read current source
   instead, and note the memory is stale so it can be updated.
4. `skip` (no hint) — apply hearsay rules: treat as context, verify against current
   code before asserting.
5. `error` — treat as `skip`. Don't block work on a broken hint.

### When to run

- Before recommending a code pattern or file location that a memory claims exists.
- Before acting on a project memory that references specific paths or state.
- NOT for preference/feedback memories with no hint (they describe behavior, not
  checkable facts).

### Writing new memories with hints

When a memory references specific code, paths, or patterns, add a `verify_hint` using
one of four allowed commands:

- `test -f <path>` — file exists
- `test -d <path>` — directory exists
- `grep -q '<pattern>' <path>` — content matches
- `ls <path>` — path is listable

Set `verified_at` to today's date. Preference/behavioral memories skip the hint (leave
both fields absent).

## Confidence & decay (recall weighting)

Two optional frontmatter fields tune how a memory ranks at recall (read by
`.framework/scripts/memory-search.sh`; HB10):

- `confidence:` — integer 0–100. **Default 50** when absent (neutral — a memory with no
  `confidence` ranks exactly as it did before). It multiplies the search's relevance
  score, so a low-confidence note is down-weighted and a high-confidence one is lifted.
  Relevance (match count) stays the primary signal; confidence shifts ties and margins.
- `source:` — `ceo-stated` | `observed` | `inferred` | `external`. A `ceo-stated`
  memory **never decays**. For any other source, if `verified_at` is present the
  effective confidence **decays ~1 point per 30 days** from that date (gstack `learn`
  pattern) — a stale unverified note quietly sinks.

Both live in the frontmatter (top-level or under `metadata:` — the parser tolerates
either). Omit them for preference/behavioral memories that aren't checkable facts; the
neutral default applies.

## Rollback

Memory files live in `~/.claude/projects/` (outside git). Before bulk-editing memories,
copy the directory as a backup — `git revert` won't help.
