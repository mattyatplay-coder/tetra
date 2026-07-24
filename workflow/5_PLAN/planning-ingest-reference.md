# planning-ingest — reference

Read only when scoping an ingest or reviewing proposals; the wrapper
(`planning-ingest.md` / `/planning-ingest`) is the operating procedure.

## When to use

- Before product work that may depend on old phase history.
- When `/memory-search` misses context that likely lives in `.planning`.
- Before archiving Workspace folders to cold storage.
- When consolidating product roadmap, model research, stagecraft, audio, or
  NLE/timeline history.

## When NOT to use

- To delete or clean `.planning`.
- To bulk-import every `.planning` file into vault raw storage.
- To rewrite product docs automatically.
- For exact code behavior — search source directly (grep; no rg on this machine).

## Derived artifacts (--write)

- `.gsd/planning-inventory/docs.jsonl`
- `.gsd/planning-inventory/phase-index.md`
- `.gsd/planning-inventory/research-index.md`
- `.gsd/planning-inventory/proposals/*.md`
- `.gsd/memory-bundles/phase-history.bundle.md`
- `.gsd/memory-bundles/planning-research.bundle.md`
- `agentos-vault/atlas/planning.md`

## Proposals

Each proposal in `.gsd/planning-inventory/proposals/` names a possible
canonical memory artifact and source files. Accepting a proposal is a
separate slice — this skill never merges docs by itself.

## Hard rules

1. **Never mutate `.planning`** — no deletes, moves, renames, or rewrites.
2. **Derived artifacts cite originals** — every index/bundle points back to
   source paths.
3. **Prefer the agentos-development `.planning` when duplicated** —
   Workspace is a read-only fallback.
4. **Proposals before merges** — consolidation must be reviewed explicitly.

## Categories

- `phase-history` — `.planning/phases/**`
- `research` — `.planning/research/**`
- `codebase` — `.planning/codebase/**`
- `audit` — `.planning/audits/**` (note plural dir vs singular category name)
- `milestone` — `.planning/milestones/**`
- `knowledge` — `.planning/knowledge/**`
- `feature-area` — known subprojects like stagecraft/audio/model integration
- `root-planning` — top-level planning docs

## Companions

`/memory-atlas` (compiled map) · `/workspace-health` (drift radar) ·
`/kb-ingest` (lossless ingest for selected high-value externals).
