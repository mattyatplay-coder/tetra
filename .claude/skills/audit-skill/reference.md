# audit-skill — reference

Read only when a verdict needs interpreting or a warning needs fixing; the
wrapper (SKILL.md / `/audit-skill`) is the operating procedure.

## What gets checked

| Check | Type | What it looks for |
|---|---|---|
| Frontmatter present | FAIL | YAML frontmatter exists between `---` markers |
| `name:` field | FAIL | Required, must match the directory name |
| `description:` field | FAIL | Required |
| `status:` field | FAIL | Required, one of `working`/`draft`/`stub` |
| Description length | WARN | >=30 chars (longer = better discoverability) |
| Description triggers | WARN | Contains "Use when..." phrasing |
| Section: When to use | WARN | Heading exists |
| Section: When NOT to use | WARN | Heading exists |
| Section: Recipe | WARN | Heading exists |
| File length | WARN | <500 lines (Anthropic guidance) |
| Referenced files | FAIL | `.framework/agents|scripts|hooks/...` paths in the doc actually exist |

## How to fix common warnings

| Warning | Fix |
|---|---|
| `description lacks 'Use when…' trigger phrasing` | Add "Use when X." to the description |
| `missing section 'When NOT to use'` | Add the section with bullets |
| `description too short` | Expand to one full sentence per trigger pattern |
| `file is N lines (>500)` | Split into sub-files and link from main SKILL.md |
| `references missing file: ...` | Create the file or remove the reference |

## When to use / not

Use: right after `/write-skill` (mandatory before status=working), when
refactoring a skill, periodic hygiene passes, before promoting a slice that
changed any SKILL.md. Not: while drafting (WARNs only), for agents
(`AGENT.md` has a different shape), for hooks/scripts (own tests).

## Hard rules

1. **FAIL must block status=working.**
2. **WARN may ship** — deferred-fix-allowed, queue as follow-up.
3. **Run after every skill edit** — takes <1s, no excuse.
4. **Audit results in the slice plan** — paste output into the plan SUMMARY.

## Canonical loop with /write-skill

```
1. /write-skill <name>
2. (manual edits to fill in recipe)
3. /audit-skill <name>  →  PASS or fix-and-rerun
4. status: working
5. /promote (when part of a slice)
```

## Provenance

mattpocock/skills `audit-skill` subagent (skill-auditor pattern);
obra/superpowers `testing-skills-with-subagents.md` (verification as
promotion criterion); agency-agents Reality Checker (gate before production).
