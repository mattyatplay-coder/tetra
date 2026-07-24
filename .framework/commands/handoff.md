---
description: End a AgentOS session safely: write handoff, commit session state, and ask before push.
argument-hint: "[optional focus or next action]"
---

# /handoff — AgentOS Session End

Use this command at the end of a session, before context gets long, or any time work must pause cleanly.

Goal: leave the next agent enough durable state to restart from `/Users/you/AgentOS` without relying on chat history.

## Non-negotiables

- Start from the parent workspace:

  ```bash
  cd /Users/you/AgentOS
  ```

- Do not push without an explicit user **yes** in the current conversation.
- Do not commit secrets, `.env` files, credential-bearing local config, caches, `__pycache__`, or accidental product artifacts.
- Do not hide dirty product-repo state. If it exists and is not part of the handoff commit, report it plainly.
- If product code changed, verify first or label the handoff as unverified.

## Step 1 — Stop running work

Check and stop session-owned background work before writing the handoff:

```bash
# If using GSD/pi background jobs, inspect them with the available process/job tools.
# Do not leave dev servers, Redis, watchers, or test jobs running unless the user explicitly asked.
```

Report anything intentionally left running.

## Step 2 — Inspect workspace state

Run:

```bash
git status --short --branch
git -C .framework status --short --branch
git -C AgentOS-development status --short --branch
git -C AgentOS-production status --short --branch
```

Also check the advice inbox:

```bash
find AgentOS-vault/advice/inbox -maxdepth 1 -type f -print | sort
```

## Step 3 — Write the durable handoff

Write or update the session handoff at:

```text
.gsd/continue.md
```

If there is an active milestone/slice, also write the slice-level handoff at:

```text
.gsd/milestones/<MID>/slices/<SID>/continue.md
```

Keep it short and current. Use this shape:

```markdown
# Continue — AgentOS

## Last action

<one sentence with evidence>

## Current state

- Parent workspace branch:
- Framework state:
- Development repo branch/state:
- Production repo branch/state:
- Active plan/handoff:
- Active UI/workflow scope:

## Next action

<one concrete action the next agent should take>

## Why

<why this is the right next action>

## Open threads

- <unfinished item or question>

## Do not

- <trap, forbidden repo/surface, stale branch, or false path>

## Verification / evidence

- <commands run, browser proof, or "Not verified — reason">
```

If the handoff is only for research/advice work, write it under the vault instead:

```text
AgentOS-vault/advice/daily-briefs/<YYYY-MM-DD>-handoff.md
```

## Step 4 — Stage only safe files

Stage the files that belong to the session handoff. Usually safe:

```bash
git add .framework/commands/handoff.md .framework
# plus intentional .gsd handoff/state files and vault advice files, as applicable
```

Before committing, always inspect staged files:

```bash
git diff --cached --name-only
git diff --cached --stat
```

If any staged file contains secrets or unrelated product changes, unstage it.

## Step 5 — Commit locally

Use a boring message:

```bash
git commit -m "chore(workspace): add session handoff"
```

For framework-only command changes, commit inside `.framework` first, then bump the parent submodule pointer:

```bash
cd .framework
git add commands/handoff.md
git commit -m "feat(commands): add session handoff command"
cd ..
git add .framework
git commit -m "chore(workspace): bump framework for handoff command"
```

## Step 6 — Ask before push

Stop and ask:

```text
Handoff is committed locally. Push now? Reply yes to push, or no to keep local.
```

Only after an explicit **yes**, run the relevant push command(s):

```bash
git -C .framework push
git push
```

If the user says no or is ambiguous, do not push.

## Final report

End with:

```text
Handoff complete:
- handoff file:
- commits:
- pushed: yes/no
- next action:
- risks/blocked:
```
