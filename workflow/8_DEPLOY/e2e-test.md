---
name: e2e-test
description: Comprehensive end-to-end testing for AgentOS pages. Launches parallel sub-agents to research the codebase (structure, database schema, potential bugs), then uses the Vercel Agent Browser CLI to test every user journey — taking screenshots, validating UI/UX, and querying the database to verify records. Run after implementation to validate everything before code review.
status: working
---

# End-to-End Application Testing

## Pre-flight Check

### 1. Platform Check

agent-browser requires **Linux, WSL, or macOS**. Check the platform:

```bash
uname -s
```

- `Linux` or `Darwin` -> proceed
- Anything else -> stop with:

> "agent-browser only supports Linux, WSL, and macOS."

Stop execution if the platform is unsupported.

### 2. Frontend & Backend Check

Verify both servers are running:

```bash
curl -s http://localhost:3000 > /dev/null && echo "Frontend OK" || echo "Frontend NOT running"
curl -s http://localhost:3001/api/health | python3 -c "import sys,json; print('Backend OK' if json.load(sys.stdin).get('status')=='ok' else 'Backend NOT OK')" 2>/dev/null || echo "Backend NOT running"
```

If either is not running:

> "Start servers first: `npm run dev` (runs both frontend on :3000 and backend on :3001)"

### 3. agent-browser Installation

Check if agent-browser is installed:

```bash
agent-browser --version
```

If the command is not found, install it:

```bash
npm install -g agent-browser && agent-browser install --with-deps
```

### 4. Test Project

AgentOS requires a project context. Get or create a test project:

```bash
# Check for existing projects
curl -s http://localhost:3001/api/projects | python3 -c "
import sys, json
projects = json.load(sys.stdin)
if projects:
    p = projects[0]
    print(f'Using project: {p[\"id\"]} ({p.get(\"name\",\"unnamed\")})')
else:
    print('NO_PROJECT')
"
```

If no project exists, create one via the UI or API.

## Phase 1: Determine Test Scope

### Option A: Full App Test (default)

If no specific page is requested, test ALL project pages:

| Page              | URL Pattern                    | Priority |
| ----------------- | ------------------------------ | -------- |
| Shot Studio       | `/projects/[id]/shot-studio`   | P0       |
| Timeline          | `/projects/[id]/timeline`      | P0       |
| Storyboard        | `/projects/[id]/storyboard`    | P0       |
| Script Lab        | `/projects/[id]/script-lab`    | P1       |
| Character Foundry | `/projects/[id]/foundry`       | P1       |
| Elements          | `/projects/[id]/elements`      | P1       |
| Audio Studio      | `/projects/[id]/audio-studio`  | P1       |
| Optics Engine     | `/projects/[id]/optics-engine` | P2       |
| Dailies           | `/projects/[id]/dailies`       | P2       |
| VFX Suite         | `/projects/[id]/vfx-suite`     | P2       |
| Stagecraft        | `/projects/[id]/stagecraft`    | P2       |
| ADR Studio        | `/projects/[id]/adr-studio`    | P2       |
| Prism             | `/projects/[id]/prism`         | P2       |

### Option B: Single Page Test

If user specifies a page (e.g., `/e2e-test shot-studio`), test only that page in depth.

## Phase 2: Parallel Research

Launch **three sub-agents simultaneously** using the Task tool. All three run in parallel.

### Sub-agent 1: Page Structure & User Journeys

> Research the target page(s) in this codebase. For each page, return:
>
> 1. **Page file location** — the exact `page.tsx` and key components imported
> 2. **Interactive elements** — all buttons, modals, dropdowns, sliders, toggles, forms, tabs
> 3. **User journeys** — complete flows (e.g., "enter prompt -> select model -> generate -> view result -> upscale")
> 4. **State management** — which Zustand stores are used, what persists
> 5. **API endpoints hit** — which backend routes the page calls
> 6. **Known issues** — check git log for recent bug fixes on this page
>
> Focus on the frontend directory: `frontend/src/app/projects/[id]/`
> Components directory: `frontend/src/components/`
> Stores: `frontend/src/lib/stores/`

### Sub-agent 2: Database & API Validation

> Research the database schema and API endpoints for the target page(s). Return:
>
> 1. **Prisma schema** — relevant models from `backend/prisma/schema.prisma`
> 2. **API routes** — from `backend/src/routes/` that the page calls
> 3. **Data flows** — what records are created/updated when the user interacts
> 4. **Validation queries** — SQLite queries to verify data after each action
>
> Database is SQLite at: `backend/prisma/dev.db`
> Query with: `sqlite3 backend/prisma/dev.db "SELECT ..."`

### Sub-agent 3: Bug Hunting

> Analyze the target page(s) for potential bugs. Focus on:
>
> 1. **TypeScript errors** — run `cd frontend && npx tsc --noEmit 2>&1 | grep -i "[page-name]"`
> 2. **Logic errors** — incorrect conditionals, missing null checks, race conditions
> 3. **UI/UX issues** — missing error handling, no loading states, broken responsive layouts
> 4. **Console errors** — any `console.error` calls without user-facing feedback
> 5. **Tailwind v4 issues** — dynamic class strings (won't work), missing static equivalents
>
> Return a prioritized list with file paths and line numbers.

**Wait for all three sub-agents to complete before proceeding.**

## Phase 3: Create Task List

Using the research results, create a task (using TaskCreate) for each:

1. **Per-page navigation test** — does the page load without errors?
2. **Per-journey test** — each user flow identified in Phase 2
3. **Responsive test** — 3 viewports per page
4. **Error state test** — what happens when things fail?

## Phase 4: Browser Testing

For each task, mark it `in_progress` and execute:

### 4a. Browser Interaction

```bash
agent-browser open http://localhost:3000/projects/[PROJECT_ID]/[page]
agent-browser snapshot -i          # Get interactive elements
agent-browser click @eN            # Click element
agent-browser fill @eN "text"      # Fill input (simple fields)
agent-browser type_text "text"     # Type into textarea (triggers React onChange)
agent-browser select @eN "option"  # Select dropdown
agent-browser press Enter          # Press key
agent-browser screenshot e2e-screenshots/[page]/[step].png
agent-browser set viewport W H    # Responsive: 375x812, 768x1024, 1440x900
agent-browser console              # Check JS errors
agent-browser errors               # Check uncaught exceptions
agent-browser close
```

**IMPORTANT:** Refs become invalid after navigation or DOM changes. Always re-snapshot after page navigation, form submissions, or dynamic content updates.

**IMPORTANT:** For textarea inputs (like prompts), use `agent-browser type_text` instead of `agent-browser fill` — fill() doesn't trigger React onChange events.

### 4b. Database Validation

After any data-modifying action:

```bash
sqlite3 backend/prisma/dev.db "SELECT id, status, inputPrompt FROM Generation ORDER BY createdAt DESC LIMIT 1"
```

### 4c. Screenshot Analysis

After each screenshot, use the Read tool to view it. Check for:

- Visual correctness — elements render properly
- Layout issues — overflow, misalignment
- Missing content — empty states where data should exist
- Error states — red banners, broken images

### 4d. Issue Handling

When a bug is found:

1. Document: expected vs actual, screenshot path
2. Fix the code directly
3. Re-test to verify the fix
4. Take a new screenshot confirming the fix

### 4e. Responsive Testing

Test key pages at three viewports:

- **Mobile:** `agent-browser set viewport 375 812`
- **Tablet:** `agent-browser set viewport 768 1024`
- **Desktop:** `agent-browser set viewport 1440 900`

## Phase 5: Cleanup

1. Close browser: `agent-browser close`
2. Note: do NOT stop the dev servers (user may need them)

## Phase 6: Report

### Text Summary

```
## E2E Testing Complete

**Pages Tested:** [count]
**Journeys Tested:** [count]
**Screenshots Captured:** [count]
**Issues Found:** [count] ([count] fixed, [count] remaining)

### Issues Fixed During Testing
- [Description] -- [file:line]

### Remaining Issues
- [Description] -- [severity: high/medium/low] -- [file:line]

### Screenshots
All saved to: `e2e-screenshots/`
```

### Markdown Export (ask first)

After the text summary, ask the user:

> "Would you like me to export the full testing report to a markdown file?"

If yes, write to `e2e-test-report.md` with per-journey breakdowns.

## AgentOS-Specific Notes

### Pages with AI Pipeline Dependencies

Shot Studio, Storyboard, and Character Foundry trigger AI generation. For these:

- **Don't actually generate** unless specifically testing the pipeline
- **Test UI interactions only** — model selection, prompt entry, parameter adjustment
- **Verify API calls** — check that the request payload is correct without waiting for results

### RunPod vs FAL Routing

If testing generation end-to-end, verify the `provider` field in the response:

- `runpod` = correct (self-hosted)
- `fal` or `civitai` = routing bug (see AGENTS.md verification standard)

### Auth

AgentOS currently has optional auth. Most pages work without login in dev mode.

### Tailwind v4

Dynamic class strings don't work. If you find any `bg-${color}` patterns, flag them.

## Model routing (MVM 2026-07-22)

Dispatch this skill's work with `model: sonnet-5` (claude-sonnet-5) — CEO-approved MVM audit
(.gsd/mvm-audit-2026-07-22.md); override registry:
`configs/routes/stage-routing.json` `skill_overrides`. Escalate to the
session model on ambiguity or repeated failure.
