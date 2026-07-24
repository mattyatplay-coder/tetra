---
name: protected-route-auth-state-proof
description: Use after a guided local executor has to create or verify a small AgentOS protected route without making the route public. Requires a strict task packet, credential-free auth-state fixture, TypeScript validation, browser selector/text validation, screenshot proof, and Teach artifact evidence.
---

# Protected Route Auth-State Proof

Use this skill only for bounded AgentOS UI route work where the route must stay protected by `AuthGuard`.

## Preconditions

- A valid local executor task packet exists.
- `allowed_files` and `expected_files` are exact and non-empty.
- The route is intentionally absent from `PUBLIC_ROUTES`.
- Browser validation declares:
  - `mode: playwright-next-protected-route`
  - `auth_state_path`
  - `require_auth_state: true`
  - `login_bootstrap_command`
  - `agentos-browser-route-proof.js --require-auth-state`

## Required Pattern

1. Create or edit only the allowlisted protected route file.
2. Do not edit `frontend/src/components/auth/AuthGuard.tsx`.
3. Do not add the route to `PUBLIC_ROUTES`.
4. Keep the route static unless the task packet explicitly allows API calls.
5. Run the focused TypeScript validation command from the packet.
6. Generate the auth-state fixture with:

```bash
node /Users/you/Claude_Fable_5/claude/.claude/scripts/agentos-auth-state-fixture.js --output <artifact>/browser-auth-state.json
```

7. Run browser proof with:

```bash
node /Users/you/Claude_Fable_5/claude/.claude/scripts/agentos-browser-route-proof.js --route <protected-route> --test-id <test-id> --auth-state <artifact>/browser-auth-state.json --require-auth-state --text "<required text>"
```

8. Accept the work only when:
   - file scope passed,
   - required markers passed,
   - TypeScript passed,
   - syntax probes passed,
   - `browser-validation.json` has `status: PASS`,
   - `browser-validation.json` has `auth.mode: storageState`,
   - `browser-validation.json` has `auth.require_auth_state: true`,
   - `browser-validation.png` exists,
   - `TEACH.md` exists.

## Verified Evidence

- Suite lane: `special6-protected-route-auth-state-proof`
- Passing run: `20260628201550-hf-co-yuxinlu1-gemma-4-12b-agentic-fable5-composer2-5-v2-3-5x-ta-agentos-live-coding-suite`
- Verified model: Gemma Q6 through the file-ops runner.
- Verified scope: simple protected eval route only.

## Do Not Use For

- Real login flows.
- Backend authorization proof.
- Production auth/security validation.
- Routes that call provider APIs or mutate user data.
- Arbitrary product feature work without a new task-specific PASS artifact.
