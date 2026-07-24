# Backend rules (workspace-level)

Symlinked into `<repo>/backend/CLAUDE.md` by `install.sh`.

## Cross-repo

- Schema changes (`prisma/schema.prisma`) cannot land in dev without a follow-up
  promote plan. Reality-Checker treats unmigrated schema drift as BLOCK.
- LLM provider changes: every `LLMService.generate()` in user-blocking flows MUST
  carry a provider fallback chain. Pattern reference lives in
  `AgentOS-vault/summaries/` under tag `llm-fallback`.

## Project-specific

Express controller pattern, Zod validation, Prisma queries, error handling at
boundaries — see migrated repo's existing backend docs.
