# Workflow Artifact Schemas

These schemas define the minimum machine-readable proof artifacts for FuguFable5 workflow runs.

Use them when a workflow gate applies:

- `browser-validation.schema.json`: browser/UI/canvas/R3F/mobile/click-path proof.
- `warning-ledger.schema.json`: build, runtime, browser, audit, dependency, test, and review warnings.
- `python-node-seam-proof.schema.json`: Node-to-Python, subprocess, script, crawler, generator, local model adapter, and CLI wrapper seams.
- `gate-completion.schema.json`: status and evidence rows for selected product-class gates.
- `handoff-resume.schema.json`: durable interruption/resume proof when a run is paused, compacted, killed, or recovered from artifacts.

The schemas are intentionally evidence-oriented. They do not prove a feature is good by themselves; they force the run to name the current files, commands, screenshots, warnings, and gate statuses that support the claim.

## Validator

Run from the workflow folder before closeout:

```bash
node scripts/validate-evidence-artifacts.mjs <session-evidence-dir> --require <artifact-types>
```

Examples:

```bash
node scripts/validate-evidence-artifacts.mjs <session-evidence-dir> --require gate-completion
node scripts/validate-evidence-artifacts.mjs <session-evidence-dir> --require browser-validation,warning-ledger,python-node-seam-proof,gate-completion,handoff-resume
```

The validator checks artifact shape and gate semantics. It fails when required artifacts are missing, when any artifact is not `PASS`, or when selected gates lack evidence rows. Use `--allow-nonpass` only to validate blocked or deferred handoff artifacts.

For harness self-tests, use the browser-proof fixture from the repo root:

```bash
./ff5 browser-proof-fixture --lane component-style-screenshot --model gemma-fable5-q6 --evidence-dir /tmp/ff5-browser-fixture
```

The fixture validates the artifact pipeline only. It is not evidence that a real product route rendered correctly.

For real browser evidence against a running app, use:

```bash
./ff5 browser-proof-runner --lane component-style-screenshot --model gemma-fable5-q6 --target-repo /path/to/product --base-url http://127.0.0.1:3000 --evidence-dir /tmp/ff5-browser-proof
```

The runner emits `qualification_scope: "proof_only"` in its scorecard. `qualify-models` treats only `qualification_scope: "model_run"` as permission evidence; `harness_fixture` and `proof_only` scorecards are validation support only.
