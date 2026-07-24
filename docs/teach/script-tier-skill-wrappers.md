---
title: Operate script-tier skills through their wrappers
type: teach
teach_type: recipe
status: verified
created: 2026-07-22
repo: /Users/you/Claude_Fable_5/FuguFable5
slice_or_task: S102-script-tier-skills
task_type: workflow token discipline
audience_model: small-local
source_commit: faee765
sources:
  - docs/features/script-tier-skill-wrappers.md
  - .gsd/mvm-audit-2026-07-22.md
  - .gsd/plans/S102-script-tier-skills.md
validation:
  - ./ff5 audit-skills
  - bash workflow/scripts/memory-search.sh smoke --limit 1
rollback: git revert faee765 263be46; docs only, backing scripts untouched.
---

## What Was Built

Nine deterministic skills are now thin script-first wrappers. The wrapper is
the whole operating procedure: exact command, contract ("run script, act
only on failure"), pointer to a reference file with the interpretive detail.

## When To Use

Any invocation of: audit-skill, workspace-health, memory-search,
mirror-status, kb-ingest, vb-motion-quality, planning-ingest,
product-checkpoint, task-lifecycle.

## When Not To Use

- Never bypass the script and re-derive its checks by hand — that is the
  exact failure mode the wrappers exist to stop.
- Never load a reference file preemptively "for context" — read it only when
  the script fails or output needs interpretation.

## Exact Steps

1. Open the skill (Skill tool or its SKILL.md). Run the command block
   verbatim from the wrapper.
2. Exit 0 / PASS: report the output, done. No reference read needed.
3. Non-zero exit, FAIL verdict, or ambiguous output: read the wrapper's
   named reference file, act per its rubric/rules, re-run.
4. Editing one of these skills later: change canonical
   `workflow/<stage>/<skill>.md` first, mirror to `.claude/skills/<skill>/SKILL.md`
   (`cmp` to confirm; memory-search/task-lifecycle deploys are symlinks —
   skip), update the reference if facts moved, run `./ff5 audit-skills`.

## Validation

Run both frontmatter `validation:` commands from the FF5 root: audit-skills
must PASS with 0 WARN; the memory-search smoke must exit 0.

## Provenance

MVM audit (CEO-approved 2026-07-22) tier 1. All 9 backing scripts pre-existed;
smoke-verified before conversion. Code review compared every wrapper+reference
against its pre-commit original; two dropped facts (mirror-status usage
sections, planning-ingest category globs) were caught and restored in faee765.

## Small-Model Task Packet

```json
{
  "schema_version": "1.0.0",
  "lane_id": "tiny-mechanical",
  "target_repo": "<FF5_ROOT>",
  "evidence_dir": "<EVIDENCE_DIR>",
  "task": {
    "summary": "Run one script-tier skill's backing script and capture output.",
    "user_request": "Execute the command block from the named wrapper SKILL.md verbatim; save stdout+exit code to the artifact.",
    "non_goals": ["Do not read or summarize the reference file.", "Do not edit any skill or script.", "Do not interpret failures — report them."]
  },
  "preconditions": ["Skill name and its wrapper command supplied verbatim by the senior harness."],
  "discovery_evidence": ["docs/teach/script-tier-skill-wrappers.md"],
  "allowed_files": [],
  "forbidden_files": ["workflow", ".claude", ".framework", "configs"],
  "validation_commands": [
    {"command": "sh -lc 'test -s <EVIDENCE_DIR>/script-run-output.txt && echo CAPTURED'", "cwd": "<FF5_ROOT>", "required": true, "notes": "must print CAPTURED"}
  ],
  "required_artifacts": ["script-run-output.txt"],
  "success_criteria": ["Command ran exactly as written.", "Output + exit code captured.", "No files edited."],
  "repair_policy": {"max_repair_loops": 0, "stop_on_invented_path": true, "stop_on_forbidden_file_touch": true},
  "capability_tier": "tiny-mechanical",
  "required_model_tier": "small"
}
```
