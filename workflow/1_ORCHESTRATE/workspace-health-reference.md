# workspace-health — reference

Read only when a check fails or output needs interpretation; the wrapper
(`workspace-health.md` / `/workspace-health`) is the operating procedure.

## What the script checks

- `.framework/scripts/audit-framework.sh` passes.
- `/memory-atlas --check` passes.
- `/agent-audit --check` passes.
- `AGENTS.md` or CLAUDE docs are not stale against `.gsd/STATE.md`.
- Dev/prod repo directories exist and have framework-facing config.
- Codex hook config exists.
- Git state is visible.
- `.mcp.json` duplication is surfaced as a warning.

Output classes: **blockers** (must fix before proceeding), **warnings**
(visible drift or cleanup), **info** (useful current state).

## When to run

- Start of a major framework or product session.
- Before archiving Workspace originals.
- Before pushing framework changes.
- After adding new skills, hooks, memory bundles, or repo migration wiring.
- When docs and state disagree.

## When NOT to use

- As a replacement for `/promote`; health is workspace-level, not slice-level.
- For source-code review (`/code-review`) or security scanning (`/security-scan`).
- When you need automatic repairs — this skill reports only.

## Hard rules

1. **Read-only by default** — only `--write` may create/update the report
   (`.gsd/health/latest.md`); it repairs nothing else.
2. **Blockers vs warnings** — never bury critical setup failures in cleanup noise.
3. **No secret values** — report only the existence of secret-bearing files,
   never contents.
4. **No automatic fixes** — remediation belongs in follow-up slices.

## Companion skills

- `/memory-atlas` — memory health and compiled bundle map.
- `/agent-audit` — specialist-agent scorecards.
- `/promote` — per-slice reality gate.
