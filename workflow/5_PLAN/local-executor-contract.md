# Local Executor Planning Contract

Referenced from `5_PLAN/plan` Step 2.5. Narrow and conditional: apply only when
the slice uses a local model, small model, "Fugu Fable 5" local executor, or a
AgentOS live-coding lane. Most plans never need this file.

If the slice will use any of those, the plan must include a
`## Local Executor Task Packet` section before code starts. Do not let the
model infer scope from prose.

> **FF5 note:** every `.claude/agentic-os/readiness/...` and
> `.claude/scripts/...` path in this contract resolves against the **target
> repo** (e.g. agentos-development), not FF5. Do not scaffold them in FF5.

The section must name:

1. **Task class** — one of `ui`, `ts-test`, `python-test`, `registry`,
   `housekeeping`, `full-stack`, or `unknown`, matching
   `.claude/agentic-os/readiness/local-executor-task-packet.schema.json`.
2. **Routing decision** — selected model and lane from
   `.claude/agentic-os/readiness/local-model-routing-scorecard.json`.
   If the scorecard marks the lane unproven or `FAIL_SAFE`, route to a stronger
   coding model instead of a local model.
3. **Allowed files** — exact paths the model may edit.
4. **Expected files** — exact paths that must appear in the model's file
   operations; every expected file must also be allowlisted.
5. **Required markers** — file/text pairs that prove the edit happened.
6. **Forbidden files** — paths or globs that make the run invalid if touched.
7. **Validation commands** — focused commands that decide success, not model
   claims.
8. **Browser validation** — for UI work, either a public eval route or a
   protected-route proof with an auth-state fixture/login bootstrap. Protected
   product routes cannot be marked browser-proven from a public-route check.
9. **Rollback path** — exact command or file-level rollback instructions.
10. **Output contract** — prefer `file-ops-json`; use `unified-diff` only when
    the patch runner is explicitly required.

The plan's `test_command` must include the local executor readiness gate when
local-model work is in scope:

```bash
node .claude/scripts/local-executor-readiness-check.js --no-run-tests
```

For live AgentOS local-model evaluations, the plan must also point to the
suite runner or a saved suite artifact:

```bash
node .claude/scripts/agentos-live-coding-suite-runner.js --help
```

Current routing policy from the scorecard:

- UI/public static eval route: local only when browser validation is configured;
  Gemma Q6 is the current proven local choice for exact guided static UI.
- Frontend TypeScript focused test/helper: Qwen 2.5 Coder 7B can be used only
  with `file-ops-json`, expected-file coverage, Vitest, TypeScript, and syntax
  probes.
- Python/pytest helper: Qwen 2.5 Coder 7B or Gemma Q6 can be used only with
  exact expected files, `py_compile`, and pytest.
- Repo housekeeping: Gemma Q6 is proven only for Git-visible docs/housekeeping
  paths with required marker validation.
- Model registry, GPU provider routing, full-stack work, protected product
  routes without auth proof: use a stronger coding model until the scorecard has
  PASS evidence for that lane.
