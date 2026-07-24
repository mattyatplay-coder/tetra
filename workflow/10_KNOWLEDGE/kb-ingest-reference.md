# kb-ingest — reference

Read only when scoping what belongs in the vault; the wrapper
(`kb-ingest.md` / `/kb-ingest`) is the operating procedure.

## When to use

- Adding external research (papers, scraped HTML, transcripts, screenshots)
  to the durable workspace memory.
- Promoting a one-off file in `/Workspace/` or the parent folder into the
  vault as part of `/triage-parent`.
- Capturing a load-bearing source the team will want to re-read months from now.

## When NOT to use

- Source-code files — those belong in a repo, not the vault.
- Ephemeral notes — if it doesn't deserve a sha256, don't ingest.
- Repo-internal documentation — that lives in `docs/`.
- Something already in the vault — kb-ingest is idempotent (same sha256 =
  no-op, exits 0 with `note: already ingested`); `--force` re-ingests with a
  new summary.

## Summary rules

The summary is a **navigation aid into the original**, not a replacement.
Cite specific passages by line/section rather than restating. Procedures →
list with line ranges. Results → state result and link. Never remove from the
template: the frontmatter block, the `Source: raw/<slug>.<ext>` line, the
`# Summary:` heading.

## What this is NOT

- NOT for committing research into repo `docs/`; research lives in the vault.
- NOT for code files; the vault is external/reference material.
- NOT for ephemeral notes.

## Hard rule (Pillar 7)

The Obsidian-summarization-with-deletion pattern is **forbidden**. Originals
stay forever. The vault is the workspace's permanent memory.
