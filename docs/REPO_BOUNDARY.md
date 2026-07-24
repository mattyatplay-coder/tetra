# Repository Boundary

FuguFable5 should be a runtime distribution, not a dumping ground for every framework experiment.

## Keep Here

- Runtime launcher and local developer entrypoints.
- Model route registries and model-task scorecards.
- Workflow SOPs and gate-specific proof requirements.
- Evidence validators and schemas used by FF5 before upstreaming.
- Teach artifacts that instruct smaller models on bounded repeatable tasks.
- Readiness harnesses and canaries that prove FF5 can perform coding work.

## Upstream To agentic-os-framework

- Generic reusable skills.
- Generic hooks and guards.
- Generic evidence validators once stable.
- Generic artifact schemas once stable.
- Templates that apply beyond FF5.
- Framework docs that should apply to every consumer.

## Keep Out

- `workflow-test-runs/` and generated app artifacts.
- `node_modules/`, `.next/`, build outputs, caches, and local databases.
- Model weights and downloaded GGUF files.
- `.env` files, API keys, auth state, tokens, credentials, and local machine secrets.
- Embedded external repositories until their license and desired tracking mode are explicit.

## First Merge Rule

When a change could belong in both places, implement it in FuguFable5 only until it has passed at least one real workflow run. Then upstream the generic part to `agentic-os-framework` and keep only FF5-specific runtime policy here.

## Current Dependency Warning

The first curated skill import keeps several upstream `.framework/` references intact. That is acceptable only because `framework.lock.json` pins the upstream kernel. A future hardening pass should either mount/sync that kernel explicitly or rewrite the imported skills into FF5-native wrappers.

The current implementation uses a generated mount:

```bash
./ff5 sync-framework
./ff5 framework-status
```

`.framework/` is ignored by git. It must match the commit pinned in `framework.lock.json`; dirty or mismatched mounts fail doctor/audit checks.
