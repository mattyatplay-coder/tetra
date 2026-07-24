# CLAUDE.md — AgentOS-production

This is the **production** repo. Render + Vercel + RunPod deploy targets.

## Repo identity

- name: `AgentOS-production`
- role: `production`
- expected_origin: `https://github.com/mattyatplay-coder/AgentOS-production.git`
- The SessionStart hook (Pillar 1) verifies this on every session open.

## Hard rules

- **No experiments.** Direct experimental work belongs in `AgentOS-development`.
- **All changes via `/promote` PR** through the Reality-Checker CI gate (Pillar 5/8).
- **No commit to `main`.** All work on slice branches.
- **The Pillar 1 cross-repo guard** blocks writes to `AgentOS-development` or anywhere outside this repo. Use a separate session for the dev repo.
- **Inherits the gatekeeper hard rules** from this repo's pre-existing CLAUDE.md (preserved on migration in S07): no deleting/renaming exported functions, no signature changes, no API shape changes, no Prisma field renames, no enum value changes.

## Workspace rules

The framework at `../.framework/` governs cross-repo behavior. Subdirectory rules
live as nested `CLAUDE.md` files under `frontend/`, `backend/`, `gpu-worker/`,
each symlinked to `../.framework/rules/<area>.md` by `install.sh`.

## Active slices

See `.gsd/STATE.md` and `../.gsd/STATE.md` (workspace).
