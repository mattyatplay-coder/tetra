# Coding conduct (workspace-level)

Auto-loaded from `.claude/rules/` for every workspace session (no `paths:` frontmatter →
launch-time, `.claude/CLAUDE.md` priority). Two behavioral rules that map to real AgentOS
mistakes, plus how they reconcile with `decide-and-act` so they don't reintroduce over-asking.

Source: Karpathy's LLM-coding-pitfalls post, via forrestchang/andrej-karpathy-skills
(principles 2 + 3; see `.gsd/karpathy-comparison.md` for the harvest + scoring).

## Simplicity First

- Write the **minimum code that solves the problem. Nothing speculative.**
- No abstraction, config knob, error-handling branch, or interface for a case that isn't here yet.
- If 200 lines could be 50, rewrite to 50.
- *Real burn this prevents:* ~200 LOC of env-var infrastructure built on an unverified assumption
  (`feedback_verify_env_vars_empirically`). Verify the assumption empirically before building for it.

## Surgical Changes

- **Touch only what the request needs.** Match the surrounding code's style, naming, and idiom.
- No drive-by refactors. Don't rename, reformat, or "clean up" code outside the task.
- Don't delete pre-existing dead code you didn't write — that's a separate decision.
- **Every changed line traces to the request.** Stage specific paths; never `git add -A` / `git add .`
  (real burn: a 622-file accidental sweep — the bash-guard now WARNs on it).

## How this reconciles with decide-and-act (NOT "ask more")

Surfacing an assumption does **not** mean asking another question. State what you assumed and why,
give the recommendation, and **proceed**. Only *block on a question* for genuine ambiguity,
conflicting signals, or destructive/irreversible actions. Don't hide confusion; don't stop the world
either. See `feedback_decide_and_act` (the mini-gauntlet: let the best path rise, present it, move).
