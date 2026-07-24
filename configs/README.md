# Configs

Runtime configuration belongs here once FF5 launcher work starts.

Expected future shelves:

- `models/`: model aliases, local/cloud capabilities, and task-fit metadata.
- `routes/`: route truth for which model handles which task class.
- `services/`: LiteLLM, llama.cpp, local proxy, and health-check settings.
- `../harness/lanes/`: golden model-qualification task lanes validated by the runtime.

Do not store secrets in this folder. Use redacted examples only.

Current files:

- `runtime.json`: launcher policy and fail-closed launch guard.
- `models/models.json`: model registry for cloud and local bounded lanes.
- `routes/routes.json`: task-class route truth and required artifacts.
- `services/services.json`: local CLI/HTTP service health targets.
- `claude-desktop/ff5-mcp.example.json`: Claude Desktop MCP config template for the guarded FF5 bridge.
- `../harness/lanes/golden-task-lanes.json`: fixed lane definitions for cross-model replay.
- `../harness/task-packet.schema.json`: required shape for resolved per-product lane task packets.
- `../harness/scorecard.schema.json`: required model/lane result shape used to compare replay outcomes.
