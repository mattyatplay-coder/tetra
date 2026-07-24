# Skill Shelf Import Audit

This repo intentionally does not track the full copied workflow shelf yet.

## Imported Now

The first import tracks only the core workflow spine:

- `task-lifecycle`
- `memory-search`
- `plan`
- `plan-review`
- `execute`
- `code-review`
- `evidence-collect`
- `promote`
- `learn`
- `teach`
- `handoff`

These are listed in `workflow/skill-import-manifest.json` and validated by:

```bash
node workflow/scripts/audit-skill-shelves.mjs
```

## Known Dependency Boundary

Several imported skills reference upstream `.framework/` scripts or agents. That is intentional for this stage: FuguFable5 is the runtime distribution, while `agentic-os-framework` remains the reusable kernel.

Materialize that kernel with:

```bash
./ff5 sync-framework
```

After the framework is mounted, the skill audit checks `.framework/` references
against the mounted files. Generated runtime files such as
`.framework/SESSION.md` are treated separately because framework scripts create
them during sessions.

Do not treat these imported skills as fully standalone until one of these is true:

1. FF5 vendors the exact required framework scripts/agents.
2. FF5 installs or mounts `agentic-os-framework` at `.framework`.
3. The skills are rewritten into FF5-native wrappers with no unresolved `.framework/` references.

## Deferred

The following shelves stay ignored until reviewed:

- `workflow/8_DEPLOY/e2e-test.md`: useful but currently AgentOS-specific and missing `status` frontmatter. (flattened layout)
- `workflow/Agents/`: large copied external agent library; needs license/provenance and routing review.
- `workflow/Tools/`: large copied tool shelf; import only tools that become runtime dependencies.
- root `skills/`: prompt/reference snapshots and external material; curate before tracking.

## Import Rule

No raw shelf dumps. Every import needs:

- a manifest entry;
- structural audit;
- dependency boundary note when it references upstream framework files;
- validation from `./ff5 test`;
- commit message naming the imported shelf.
