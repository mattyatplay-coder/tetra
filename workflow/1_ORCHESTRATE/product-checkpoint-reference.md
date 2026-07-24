# product-checkpoint — reference

Read only when deciding whether/why to checkpoint; the wrapper
(`product-checkpoint.md` / `/product-checkpoint`) is the operating procedure.

## When to use

- After `/product-stabilization` returns `NO_GO_FOR_PRODUCT_EDITS`.
- Before accepting, stashing, committing, pulling, or rebasing product repo work.
- Before selecting the first product implementation slice.
- When dirty product work is mixed with runtime artifacts, screenshots, or
  framework onboarding files.

## When NOT to use

- To edit product files, or to commit/stash product work.
- To copy untracked file contents into the workspace.
- To include `.mcp.json` diff content.

## Artifacts written (--write)

Under `.gsd/product-checkpoints/latest/`: `manifest.json`, `report.md`,
`development-status.txt`, `production-status.txt`,
`development-tracked.patch`, `production-tracked.patch`,
`development-untracked.json`, `production-untracked.json`.

## Hard rules

1. **No product repo mutation** — no stash, commit, pull, rebase, checkout,
   reset, clean, or file edits.
2. **No secret content** — `.mcp.json` status may be recorded, but patch
   content must be excluded.
3. **Untracked inventory only** — never copy untracked file contents.
4. **Checkpoint before implementation** — the first product slice starts only
   after this package is reviewed.

## Companions

`/product-readiness` (branch/dirty/drift scan) · `/product-stabilization`
(go/no-go gate) · `/planning-triage` (historical planning context).
