# Frontend rules (workspace-level)

Symlinked into `<repo>/frontend/CLAUDE.md` by `install.sh`. Loads when working
inside any `frontend/` subtree.

## Cross-repo

- UI-visible changes in `AgentOS-development` MUST run `/bughunt-ui` before `/promote`.
- Shared component edits: trace consumers in BOTH repos before merge — the cross-repo
  guard prevents accidental dual-repo editing, but consumer trace is still on you.

## Project-specific

Project-level frontend conventions (React 19, Next.js 16, Zustand stores, Tailwind
tokens, Next.js dev-server 30s proxy timeout) live in the migrated repo's existing
docs and the per-repo `frontend/CLAUDE.md` content (which extends this file by
appending below the symlink target — TODO: install.sh should support that).
