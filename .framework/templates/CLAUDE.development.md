# CLAUDE.md — AgentOS-development

This is the **development** repo. Experimental features land here first.
Promote to `AgentOS-production` only via `/promote` (Pillar 8) — never edit prod directly.

## Repo identity

- name: `AgentOS-development`
- role: `development`
- expected_origin: `https://github.com/mattyatplay-coder/AgentOS.git`
- The SessionStart hook (Pillar 1) verifies this on every session open.

## Hard rules

- **Experiments only.** Anything users will see belongs in `AgentOS-production` after `/promote`.
- **No direct cross-repo edits.** The Pillar 1 PreToolUse guard blocks writes outside this repo. Cross-repo work happens via `/promote` PRs or by opening a session in the target repo.
- **Mark promote-candidates** in the slice plan: `STATUS: promote-candidate`. Reality-Checker reads this.
- **Knowledge ingest** writes to `../AgentOS-vault/` via the `kb-ingest` skill — never paste raw research files into `docs/`.
- **Worktrees** are allowed here (Pillar 9). Use `.worktreeinclude` to bring `.env`/`local-services` along.

## Workspace rules

The framework at `../.framework/` governs cross-repo behavior. Subdirectory rules
live as nested `CLAUDE.md` files under `frontend/`, `backend/`, `gpu-worker/`,
each symlinked to `../.framework/rules/<area>.md` by `install.sh`.

## Active slices

See `.gsd/STATE.md` and `../.gsd/STATE.md` (workspace).
