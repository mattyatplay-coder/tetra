# GPU worker rules (workspace-level)

Symlinked into `<repo>/gpu-worker/CLAUDE.md` by `install.sh`.

## Cross-repo

- Docker images built from the dev repo only. Production repo lags by design;
  `gotcha_production_handler_lag_dev_AgentOS` documents this. Tag with
  `--platform linux/amd64`.
- LTX-2 changes: read the LTX-2 atlas in `AgentOS-vault/atlas/` before editing
  any `gpu-worker/handlers/sample_*` or pipeline file. Performance baselines
  (1080p×20s under 5min cold) are PROVEN — don't re-question them.

## Project-specific

RunPod handler patterns, Pydantic schemas, lazy model loading, deterministic
seeds — see migrated repo's existing gpu-worker docs.
