# Repo Operations — one trunk, disposable everything else

How every agentos repo is run, by any model, any session. Written 2026-07-17
(S66) after diagnosing why shipped work "disappeared": local checkouts sat on
stale feature branches (local main was 50 commits behind GitHub) and new work
silently based off them. These rules + their mechanical gates make that class
of regression impossible.

## The five rules

1. **GitHub `main` is the only truth.** A feature exists when its PR is merged
   to `origin/main` and CI is green — never before. Local checkouts and
   worktrees are disposable views; deleting one must never lose anything.
2. **Sessions cannot start stale.** Every managed worktree bases off the
   remote default branch, fetched at creation time (freshness gate in
   `ff5-managed-worktrees create`; `--base` is an explicit, recorded
   override). Never base work on "whatever branch the checkout is on."
   Note: worktree creation — including `--dry-run` — performs a real
   `git fetch` (network) so the gate can never pass on stale refs.
3. **Nobody builds in parked checkouts.** `agentos-development` and
   `agentos-production` are reference views. All building happens in
   managed worktrees via `./ff5 claude`. (Enforced by FF5 hard rule 2/3 and
   the unmanaged-session warning.)
4. **Sessions cannot end silently.** Close-or-park at every session end; the
   branch is pushed before close; merged session branches are deleted. The
   open-work radar surfaces strays, ship-rate, and wall notes at session
   start.
5. **Risks travel on the breakroom wall.** `WALL.md` at the workspace root:
   append-only `- [ ] date (who) — risk` notes; resolve by flipping to
   `[x]` with an outcome line; never delete. The radar prints open notes
   every session. If your change touches a risk on the wall, address or
   acknowledge the note before merging.

## The specialist gate (agentos product work)

For any slice touching shared state (Zustand stores), backend
controllers/services, or GPU handler routing: run the `agentos-specialist`
skill's impact analysis at Review, and pin its findings as a wall note (or
resolve an existing one). No merge without it. Pages-only or copy-only tweaks
are exempt.

## Topology (fixed 2026-07-17, keep it this way)

- One remote per checkout: `origin` → GitHub. (Removed: dead `dev` remote to
  ~/Workspace, duplicate `ghdev`/`ghprod`.)
- Docs live in `~/agentos_docs`, not in repos. Repos keep only live config
  (CLAUDE.md, AGENTS.md) and code-adjacent `docs/`.
- The workspace repo (agentos root) tracks governance/config only; product
  code never lands there.

## Branch hygiene

- Session branches: `vb/<slice-id>` (managed worktrees do this). Delete after
  merge.
- `claude/*` and other auto-named strays: candidates for a weekly sweep —
  list them, CEO approves, then delete. Never force-delete an unmerged branch
  without the CEO seeing the list.

## Named upgrade paths

- Wall notes → structured (JSON) once volume justifies it.
- Specialist gate → mechanical governance artifact (impact-note validator).
- Post-merge branch auto-delete via GitHub repo setting (CEO toggles it).
