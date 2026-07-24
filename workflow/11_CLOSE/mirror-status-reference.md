# mirror-status — reference

Read this only when interpreting results or troubleshooting; the wrapper
(`mirror-status.md` / `/mirror-status`) is the operating procedure.

## When to use

- Start of any session that might touch shared backend/frontend code — know
  the baseline drift before adding to it.
- Before deciding whether a new feature can ship to prod (drift in
  load-bearing files = risky).
- After a mirror push — verify the post-mirror state.
- Periodically (weekly?) for hygiene.

## When NOT to use

- For repo-local paths — `mirror-status` already excludes them by design.
- For active feature branches — the skill compares each repo's working tree,
  not branches. Check out the branch you care about first.

## Output states

| State | Meaning |
|---|---|
| `identical` | Files / trees are byte-for-byte equal |
| `drift-file` | Single file with different content |
| `drift-tree` | Directory with N diffs (count shown) |
| `dev-missing` | Path exists in prod but not dev |
| `prod-missing` | Path exists in dev but not prod |
| `both-missing` | Path doesn't exist in either (config not adopted) |
| `type-mismatch` | One side is a file, other is a dir (weird) |

Plus a one-line verdict: ALIGNED or DRIFT DETECTED.

## Interpreting the report

A handful of `drift-tree` results is normal — both repos accumulate
local-only test files, dev-only experiments, etc. The signal you care about:

- **Large diff counts on `backend/src`, `frontend/src`** → genuine
  divergence; specific commits need to mirror over.
- **Drift on `backend/prisma`** → schema divergence is dangerous (migrations
  won't match prod). Reconcile NOW.
- **Drift on `backend/package.json` / `frontend/package.json`** →
  dependency divergence; security patches may not be uniform.
- **Drift on `.gitignore`** → minor but creates inconsistent dev experience.
- **`both-missing` for tsconfig variants** → not yet adopted; not a drift
  issue, just a "feature not in this repo."

## Workflow: from drift to alignment

1. Run `/mirror-status` → see drift on `backend/src`.
2. `bash .framework/scripts/mirror-status.sh --json | jq` for details.
3. For each drifting commit in dev that should be in prod:
   - `git -C <dev-repo> log -- backend/src/<file>` → identify the SHA.
   - `/mirror --from dev --commit <sha>`.
4. Run `/mirror-status` again to verify the fix.

## Limitations

- **Compares working trees, not branches.** A feature branch with deferred
  mirroring reads as drift. Check out main in each repo for apples-to-apples.
- **No semantic understanding.** A renamed file = "drift" even if equivalent.
- **`tools/` is noisy.** Local install artifacts count as drift anyway.
- **Default repo roots** are `/Users/you/AgentOS/...`
  (capital V — same directory on case-insensitive APFS as the canonical
  lowercase path). Override with `AGENTOS_DEV` / `AGENTOS_PROD` env vars;
  never edit `.framework/scripts/` (generated).

## Customizing the path list

Mirrors-by-default paths are hardcoded in `mirror-status.sh` as
`MIRROR_PATHS=(...)`. If the CLAUDE.md mirror rules change, regenerate via the
framework source. Don't hide a path from the report because it's currently
drifted — that defeats the purpose.

## Why this exists

> "I have so many different worktrees and files spread over my entire project
> folder. Production has been getting the most attention. We have completely
> diverged from dev."

Until you can SEE the drift, you can't decide what to mirror. `/mirror-status`
finds drift; `/mirror` applies the fix. Use them as a pair.
