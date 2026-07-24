# memory-search — reference

Read only when queries misbehave or you need the architecture rationale; the
wrapper (`memory-search.md` / `/memory-search`) is the operating procedure.

## 3-layer memory architecture

```
Layer 1 — Hot       Always loaded: CLAUDE.md, STATE.md, active slice plan, CONTEXT.md
Layer 2 — Warm  ←   /memory-search returns top-N paths; agent Reads only what it needs
Layer 3 — Cold      vault/raw/<sha256>.<ext>: loaded ONLY by explicit reference
```

Replaces the old "always load MEMORY.md (27 KB)" pattern.

## Query craft

1–3 words; most-specific keyword wins. Multi-word queries need the words on
the **same line** to match (grep, not embeddings). Examples:
- "sample-model banding" — finds the gotcha
- "provider fallback" — finds the pattern
- "lossless ingest" may find nothing; retry "lossless" alone

## Output columns

- `MATCH` — # of matching lines (higher = more relevant)
- `BYTES` — file size (smaller = more focused topic)
- `PATH` — relative to vault or memory dir
- `preview` — the file's `description:` field or H1

Read **only** the top 1–3 most relevant files. Never the whole list.

## Search roots

| Root | Contents | Override env |
|---|---|---|
| `agentos-vault/` | Obsidian-style vault: summaries/, atlas/, codebase/, etc. | `AGENTOS_VAULT` |
| `~/.claude/projects/.../memory/` | Auto-memory: feedback/project/gotcha/reference files | `CLAUDE_MEMORY_DIR` |

Canonical vault root: `/Users/you/agentos/agentos-vault/`.

## When NOT to use

- *Current state* questions (active slice, last activity) — STATE.md, already hot.
- *Code questions* — Grep/Glob directly; this searches vault + memory artifacts only.
- *Full-text reasoning* — search finds files; you still Read them.

## Limitations

- No semantic search — grep only. Semantic match: query Pinecone
  (`agentos-knowledge` index, see MEMORY.md header).
- Only `*.md` (or the typed prefix); returns paths, never content — by design.

## Design provenance

- mattpocock/skills CONTEXT.md + caveman patterns — keep tokens low until
  information is genuinely needed.
- gsd-2 exec/digest separation — search produces a digest, not full content.
- Score = match-count + size: match-density beats raw count; small focused
  files outrank sprawling logs.

## Companion: `/kb-ingest`

`/kb-ingest <file>` ADDS to the vault (lossless: raw copy + summary);
`/memory-search <q>` READS from it. Together they form the full vault loop.
