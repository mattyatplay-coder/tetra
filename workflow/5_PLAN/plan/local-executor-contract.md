# Local Executor Planning Contract (AgentOS / Fugu)

**Scope note:** This applies only when using local/small models or the Fugu Fable 5 executor for AgentOS live-coding lanes. It is narrow and conditional.

If your slice will use a local model, "Fugu Fable 5" local executor, or any AgentOS live-coding lane, the plan **should** include a `## Local Executor Task Packet` section.

> **Path resolution:** All `.claude/agentic-os/readiness/...` and `.claude/scripts/...` paths resolve against the **target repo** (e.g. agentos-development), not FF5. Do not scaffold them here.

The section should name:

1. **Task class** — one of `ui`, `ts-test`, `python-test`, `registry`, `housekeeping`, `full-stack`, or `unknown` (see `local-executor-task-packet.schema.json`).
2. **Routing decision** — selected model + lane from the local-model-routing-scorecard. If unproven or `FAIL_SAFE`, prefer a stronger model.
3. **Allowed files** — exact paths the model may edit.
4. **Expected files** — paths that must appear in operations (must also be allowlisted).
5. **Required markers** — file/text pairs proving the edit.
6. **Forbidden files** — paths/globs that invalidate the run.
7. **Validation commands** — focused commands (not model claims).
8. **Browser validation** — for UI: public eval route or protected-route proof with auth fixture.
9. **Rollback path** — exact command or file-level instructions.
10. **Output contract** — prefer `file-ops-json`; `unified-diff` only if required.

The plan's `test_command` should include the readiness gate when applicable:

```bash
node .claude/scripts/local-executor-readiness-check.js --no-run-tests
```

For live evaluations, also reference the suite runner.

**Current routing policy (from scorecard, as of last update):**

- UI/public static: local only with browser validation (Gemma Q6 preferred for guided static UI).
- Frontend TS test/helper: Qwen 2.5 Coder 7B only with file-ops-json + coverage + Vitest + TS + syntax probes.
- Python/pytest: Qwen or Gemma only with exact expected files + py_compile + pytest.
- Housekeeping: Gemma Q6 only for Git-visible docs with markers.
- Other (model registry, GPU, full-stack, protected routes): use stronger model until scorecard has PASS evidence.

**Recommendation:** Only include this section when the target and model are confirmed. Otherwise keep plans lean and use the standard recipe.
