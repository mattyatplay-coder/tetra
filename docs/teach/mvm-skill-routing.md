---
title: Dispatch grunt-tier skills on their MVM model
type: teach
teach_type: recipe
status: verified
created: 2026-07-22
repo: /Users/you/Claude_Fable_5/FuguFable5
slice_or_task: S101-mvm-model-routing
task_type: model routing
audience_model: small-local
source_commit: 5c139f9
sources:
  - docs/features/mvm-skill-routing.md
  - .gsd/mvm-audit-2026-07-22.md
  - configs/routes/stage-routing.json
  - workflow/scripts/advise.mjs
validation:
  - ./ff5 advise --json
  - ./ff5 audit-skills
rollback: git revert 5c139f9; overrides block is additive, advise falls back to stage routing only.
---

## What Was Built

Nineteen grunt-tier skills now carry an explicit dispatch model (12 on
claude-haiku-4-5, 7 on claude-sonnet-5) in the `skill_overrides` block of
`configs/routes/stage-routing.json`. `./ff5 advise` validates and reports
them. Judgment skills (35) are deliberately absent and keep the session model.

## When To Use

Before dispatching any skill's work to a subagent: check whether the skill is
in `skill_overrides`; if yes, pass that model in the Agent-tool dispatch.

## When Not To Use

- Never route a skill NOT in the block to a smaller model on your own
  judgment — the tier assignment is a CEO decision (.gsd/mvm-audit-2026-07-22.md).
- Never keep a failing haiku/sonnet dispatch grinding: escalate to the session
  model after ambiguity or repeated failure (the routing note in each SKILL.md
  says so).

## Exact Steps

1. Look up the skill:

   ```bash
   ./ff5 advise --json | node -e 'const c=[];process.stdin.on("data",d=>c.push(d)).on("end",()=>{const p=JSON.parse(c.join(""));console.log(JSON.stringify(p.skill_overrides[process.argv[1]]||"no override — use session model"));});' <skill-name>
   ```

2. If an override exists, dispatch the skill's work with that `model` value.
3. If the subagent output is ambiguous or fails twice, redo on the session
   model and note the escalation in evidence.

## Validation

Run the two frontmatter `validation:` commands from the FF5 root: advise must
exit 0 with a 19-key `skill_overrides` object; audit-skills must PASS.

## Provenance

MVM audit run in-session 2026-07-22 over all 63 deployed skills; CEO approved
verbatim "approved". Applied as S101 (plan `.gsd/plans/S101-mvm-model-routing.md`),
code-reviewed APPROVE with zero findings; reviewer independently re-ran the
validation commands and a fail-loud mutation test.

## Small-Model Task Packet

```json
{
  "schema_version": "1.0.0",
  "lane_id": "tiny-mechanical",
  "target_repo": "<FF5_ROOT>",
  "evidence_dir": "<EVIDENCE_DIR>",
  "task": {
    "summary": "Report the MVM dispatch model for one named skill.",
    "user_request": "Run ./ff5 advise --json and extract the skill_overrides entry for the supplied skill name into the artifact.",
    "non_goals": ["Do not edit stage-routing.json.", "Do not edit any SKILL.md.", "Do not dispatch any subagent."]
  },
  "preconditions": ["Skill name supplied verbatim by the senior harness."],
  "discovery_evidence": ["configs/routes/stage-routing.json", "docs/teach/mvm-skill-routing.md"],
  "allowed_files": [],
  "forbidden_files": ["configs", "workflow", ".claude"],
  "validation_commands": [
    {"command": "sh -lc './ff5 advise --json > /dev/null && echo ADVISE_OK'", "cwd": "<FF5_ROOT>", "required": true, "notes": "must print ADVISE_OK"},
    {"command": "sh -lc 'grep -c \"model\" <EVIDENCE_DIR>/mvm-lookup.json'", "cwd": "<FF5_ROOT>", "required": true, "notes": "artifact must contain a model field or the literal no-override note"}
  ],
  "required_artifacts": ["mvm-lookup.json"],
  "success_criteria": ["Correct entry (or explicit no-override) captured.", "No files edited."],
  "repair_policy": {"max_repair_loops": 0, "stop_on_invented_path": true, "stop_on_forbidden_file_touch": true},
  "capability_tier": "tiny-mechanical",
  "required_model_tier": "small"
}
```
