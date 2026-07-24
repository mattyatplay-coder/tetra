---
name: component-style-screenshot-proof
description: Reproduce the verified Fugu Fable 5 component-style eval-route pattern from a strict local executor task packet. Use for small, exact component style updates that require TypeScript validation plus browser screenshot proof; do not use for protected product routes or broad UI redesigns.
status: candidate
model_eligibility: gemma4-v2-Q6_K-with-local-executor-harness
---

# Component Style Screenshot Proof

Use this only for bounded component-style work where the harness provides a
complete task packet. The verified source pattern is
`special5-component-style-screenshot-proof`, which passed with Gemma Q6 using
file-ops JSON, TypeScript validation, browser selector/text checks,
`browser-validation.png`, and a Teach artifact.

## Input Contract

- A valid local executor task packet.
- `task_type` is `ui`.
- `output_contract.mode` is `file-ops-json`.
- `allowed_files` and `expected_files` are exact and non-empty.
- `expected_files` includes each file the component, route, or public-route
  allowlist change needs.
- `browser_validation.required` is `true`.
- `browser_validation.command` runs
  `.claude/scripts/agentos-browser-route-proof.js`.

## Allowed Work

- Create or update one small React component from exact instructions.
- Create or update one public eval route that renders that component.
- Add the eval route to `AuthGuard` public routes when the task packet
  explicitly allowlists that file.
- Use Tailwind classes already supplied by the task packet.

## Forbidden Work

- Do not touch protected product routes unless the packet declares
  `browser_validation.auth_state_path` or `login_bootstrap_command`.
- Do not make broad visual redesigns.
- Do not edit files outside `allowed_files`.
- Do not add dependencies, provider calls, image generation, GPU calls, or app
  state wiring.
- Do not claim success from model self-reporting.

## Procedure

1. Validate the task packet before model execution.
2. Run the output-discipline canary.
3. Reject the task if context-fit preflight leaves too little completion budget.
4. Ask the local model for file-ops JSON only.
5. Dry-run file operations and reject missing `expected_files`.
6. Apply only after dry-run succeeds.
7. Run the packet's TypeScript or focused validation command.
8. Run browser proof and require both `browser-validation.json` status `PASS`
   and `browser-validation.png`.
9. Create `TEACH.md` only after validation and browser proof pass.
10. Promote only this exact task class, never the whole model.

## Validated Command Shape

```bash
LLAMA_BASE_URL=http://127.0.0.1:11434/v1 \
EVAL_CONTEXT_TOKENS=8192 \
OLLAMA_CONTEXT_LENGTH=8192 \
LLAMA_MAX_TOKENS=4096 \
node .claude/scripts/agentos-live-coding-suite-runner.js run \
  --model 'hf.co/yuxinlu1/gemma-4-12B-agentic-fable5-composer2.5-v2-3.5x-tau2-GGUF:Q6_K' \
  --runner-cmd 'node /Users/you/Claude_Fable_5/claude/.claude/scripts/local-llama-fileops-runner.js' \
  --tests special5-component-style-screenshot-proof
```

## Acceptance Evidence

- `file-ops-apply-result.json` status `PASS`.
- `validation.json` has `command_status`, `syntax_status`, and
  `browser_status` all `PASS`.
- `browser-validation.json` status `PASS`.
- `browser-validation.png` exists.
- `TEACH.md` exists.
- `suite-summary.json` status `PASS`.
