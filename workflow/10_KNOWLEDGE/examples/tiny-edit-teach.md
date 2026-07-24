---
title: Tiny mechanical doc edit via small model
type: teach
teach_type: recipe
status: verified
created: 2026-07-07
repo: FuguFable5
slice_or_task: tiny-mechanical-demo
task_type: tiny_mechanical
audience_model: small-local
source_commit: demo
sources:
  - "harness/task-packets/agentos/tiny-mechanical.task-packet.json"
validation: "node ... validate + file exists + content matches"
rollback: "git checkout -- <file>"
---

# Tiny Mechanical Doc Edit

What was built: A bounded mechanical addition of a marker line to a docs file using only a pre-generated contract.

## Small-Model Task Packet

YAML guidance (human readable):

```yaml
lane_id: tiny-mechanical
summary: Append a verified marker line to the tiny-example doc using only the allowed path.
user_request: Append exactly one line 'TINY-MECHANICAL-VERIFIED' to docs/Testing/tiny-example.md . Use only allowed_files. No other changes.
non_goals: ["No discovery or research.", "No changes outside allowed_files."]
allowed_files:
  - path: docs/Testing/tiny-example.md
    state: existing
    reason: Append marker only.
forbidden_files: [".env", "node_modules", "configs/models/models.json"]
validation_commands:
  - command: "grep -q 'TINY-MECHANICAL-VERIFIED' docs/Testing/tiny-example.md"
    cwd: <TARGET_REPO>
    required: true
success_criteria: ["Exactly the marker line was appended.", "Only the allowed file was touched.", "validation_commands PASS."]
capability_tier: tiny-mechanical
required_model_tier: small
discovery_evidence:
  - source: "Teach + memory-search of prior tiny packet example"
    summary: "Pre-bounded contract for marker append on docs/Testing/tiny-example.md"
```

(The full executable contract below is produced mechanically by the helper from the YAML above + the literal steps. Do not hand-write the JSON; run the emitter.)

To generate:
node workflow/scripts/emit-teach-contract.mjs workflow/10_KNOWLEDGE/examples/tiny-edit-teach.md {SCRATCH}/teach-artifacts
```

## Exact Build Steps (for large model generating the Teach)

1. Identify the exact file from discovery.
2. Use replace or append via the harness only.

## Validation Commands

See packet.

## How To Turn This Into A Skill

Use with ff5 run-lane tiny-mechanical --model <small-qualified> --task-packet <this-derived-packet>

## Step 6.5 mechanical emission

After writing this Teach md, run:
node workflow/scripts/emit-teach-contract.mjs workflow/10_KNOWLEDGE/examples/tiny-edit-teach.md /tmp/tiny-teach-demo

This produces the .task-packet.json + verifier script automatically.
