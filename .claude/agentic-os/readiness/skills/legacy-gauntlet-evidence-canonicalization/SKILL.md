# Legacy Gauntlet Evidence Canonicalization

Use this skill when reviewing old S26-S30 Agentic OS evidence and deciding what can become canonical ground truth.

## Command

```bash
node .claude/scripts/canonicalize-legacy-gauntlet-evidence.js
```

## Rules

- Treat S43 artifacts as the canonical index of old local evidence.
- Do not treat untracked raw S26, S28, or S30 folders as readiness proof.
- Treat S27 Fugu as proposal/validator only until a separate runtime promotion passes.
- Treat S29 as historical blocked readiness evidence until a fresh current-route gauntlet passes.
- Require route_config or endpoint_metadata for provider truth.
- Require live model calls for OpenCode parity and live recall before those gates pass.
