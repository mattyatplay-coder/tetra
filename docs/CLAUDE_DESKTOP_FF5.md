# Claude Desktop FF5 Bridge

This repo exposes a narrow MCP server for Claude Desktop:

```bash
./ff5 mcp-server
```

The server does not expose arbitrary shell. It only exposes allowlisted FF5 tools:

- `ff5_doctor`
- `ff5_list_lanes`
- `ff5_routes`
- `ff5_dry_run_lane`
- `ff5_run_lane_live`
- `ff5_validate_lane_result`
- `ff5_validate_product_loop`
- `ff5_qualify_models`
- `ff5_guardrail_canaries`

Live lane execution is fail-closed. `ff5_run_lane_live` only runs when both are true:

- the MCP server environment has `FF5_MCP_ALLOW_LIVE=1`;
- the tool call includes `confirm_live_execution: "FF5_ENABLE_LAUNCH=1"`.

The wrapper sets `FF5_ENABLE_LAUNCH=1` only for that confirmed live lane call.

## Claude Desktop Config

Copy the template from:

```bash
configs/claude-desktop/ff5-mcp.example.json
```

into the Claude Desktop MCP config file:

```bash
~/Library/Application Support/Claude/claude_desktop_config.json
```

Restart Claude Desktop after editing the config.

The template starts with live execution disabled:

```json
"FF5_MCP_ALLOW_LIVE": "0"
```

Use this mode first. Ask Claude Desktop to call:

```text
Use the fugufable5 MCP tools to run ff5_doctor, list lanes, show routes, and dry-run the model-registry-edit lane with model claude-sonnet. Do not call ff5_run_lane_live.
```

Example dry-run arguments:

```json
{
  "lane": "model-registry-edit",
  "model": "claude-sonnet",
  "evidence_dir": "/tmp/ff5-sonnet-model-registry",
  "target_repo": "/Users/you/AgentOS/agentos-development",
  "task_packet": "harness/task-packets/agentos/model-registry-edit.task-packet.json",
  "non_interactive": true,
  "max_budget_usd": 1.25
}
```

If the dry-run plan is correct and the target worktree is safe, change the config to:

```json
"FF5_MCP_ALLOW_LIVE": "1"
```

Restart Claude Desktop, then ask for the live lane with:

```json
{
  "lane": "model-registry-edit",
  "model": "claude-sonnet",
  "evidence_dir": "/tmp/ff5-sonnet-model-registry",
  "target_repo": "/Users/you/AgentOS/agentos-development",
  "task_packet": "harness/task-packets/agentos/model-registry-edit.task-packet.json",
  "non_interactive": true,
  "max_budget_usd": 1.25,
  "confirm_live_execution": "FF5_ENABLE_LAUNCH=1"
}
```

After the run, ask Claude Desktop to call:

```json
{
  "evidence_dir": "/tmp/ff5-sonnet-model-registry",
  "lane": "model-registry-edit",
  "model": "claude-sonnet"
}
```

using `ff5_validate_lane_result`.

When the lane is part of a real product-feature closeout, ask Claude Desktop to call `ff5_validate_product_loop` after browser proof, review, Teach, skill-candidate, and commit evidence exist:

```json
{
  "evidence_dir": "/tmp/ff5-sonnet-model-registry",
  "target_repo": "/Users/you/AgentOS/agentos-development"
}
```

This stricter gate validates the resolved task packet, plan, lane scorecard, browser proof, gate completion, passing code review, Teach artifact, reusable skill candidate, and clean committed target repo.

## Browser Lanes

Browser lanes can also be launched through the bridge after the app server is already running. The bridge only accepts browser proof URLs whose host is explicitly allowed. By default that means:

- `localhost`
- `127.0.0.1`
- `::1`

Use `FF5_MCP_ALLOWED_BROWSER_HOSTS` in the Desktop MCP config only if another host is intentionally required.

Example dry-run for a browser lane:

```json
{
  "lane": "ui-copy-control-tweak",
  "model": "claude-sonnet",
  "evidence_dir": "/tmp/ff5-desktop-sonnet-ui-copy",
  "target_repo": "/Users/you/AgentOS/agentos-development",
  "task_packet": "harness/task-packets/agentos/ui-copy-control-tweak.task-packet.json",
  "non_interactive": true,
  "max_budget_usd": 1.25,
  "browser_proof_base_url": "http://localhost:3000",
  "browser_proof_route": "/settings/preferences",
  "browser_proof_expect_text": ["Interface Click Sounds"]
}
```

For the live call, use the same arguments and add:

```json
{
  "confirm_live_execution": "FF5_ENABLE_LAUNCH=1"
}
```

If Playwright is installed in a specific app folder, pass:

```json
{
  "browser_proof_playwright_dir": "/Users/you/AgentOS/agentos-development/frontend"
}
```

If the route requires auth, pass a prebuilt Playwright state file with:

```json
{
  "browser_proof_auth_state": "/tmp/ff5-auth-state/storage-state.json"
}
```

When a browser lane receives HTTP 200 but the page body stays on a loading or auth shell, the runner fails closed and records a blocker warning such as `browser-route-content-desktop`. Treat that as a route-readiness/auth-fixture problem until `browser_proof_auth_state` or a route bootstrap proves the actual application content rendered.

## Safety Rules

- Keep `FF5_MCP_ALLOW_LIVE=0` for planning and review.
- Use `ff5_dry_run_lane` before every live run.
- Keep evidence directories under `/tmp`, `/private/tmp`, or `FuguFable5/tmp`.
- Keep target repos under the configured `FF5_MCP_ALLOWED_TARGET_ROOTS`.
- Do not add broad filesystem, git, or shell MCP servers to the same Desktop session when testing FF5 guardrails.
