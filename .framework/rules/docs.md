# Docs rules (workspace-level)

Loaded by Claude Code when working in `docs/` subtrees of either repo.

## Hard rules

- **Originals belong in the vault, not in `docs/`.** Use `/kb-ingest` to add
  research files. They are hashed, copied to `AgentOS-vault/raw/`, summarized
  with a mandatory `Source:` link, and indexed. The original is never deleted.
- **Decision records** live in `docs/agent-os/decisions/` (workspace) or each
  repo's existing decision dir. `AgentOS-vault/atlas/` is the cross-link layer.
- **Generated docs** from a slice plan land in `docs/slices/<slice-id>/`.
