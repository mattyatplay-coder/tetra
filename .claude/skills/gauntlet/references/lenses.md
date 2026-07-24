# Decision lenses — the legible mini-gauntlet

Twelve named reasoning lenses. The point of naming them is **legibility**: when
`decide-and-act` says "the best path rose to the top," it can cite *which* lens
settled it — not a black box. Cite a lens by its key (e.g. `[lens: inversion]`)
in a recommendation, a brainstorm kill, or an `/execute` Taste-step.

Source: TÂCHES `consider/*` command set (12 lenses), promoted into `.framework/`
so they survive a fresh clone (machine-local `~/.claude/commands/consider/` is
not in git — Pillar-10). Frontmatter + command-runner scaffolding stripped; the
reasoning core kept.

## How this differs from the gauntlet's generation lenses (don't conflate)

`gauntlet.workflow.js` has its own **6 generation lenses** (`prior-art`,
`first-principles`, `simplest-thing`, `risk-first`, `constraint-driven`,
`out-of-box`) — those are *strategies for proposing new approaches*. The 12 below
are **decision lenses** — *ways to judge between options that already exist*. They
overlap by name in one case (`first-principles`) but serve different phases:
generation fans out, decision lenses choose.

## Consumers

- `decide-and-act` (the mini-gauntlet) — name the lens that made the call.
- `/brainstorm` — name the lens behind each "killed because…".
- `/gauntlet` — its tournament already names the *generation* lens per approach;
  these decision lenses are for the human-facing recommendation.
- `/execute` (HB7) — a Taste-step pauses with a lens-cited recommendation.

---

## first-principles
**Break to fundamentals and rebuild from base truths.**
Core question: *"Strip every assumption — what is irreducibly true here, and what follows from only that?"*
Reach for it when: convention is being copied by analogy ("X worked for Y so…") and you suspect the analogy doesn't hold. Surfaces hidden assumptions; separates necessity from habit.

## inversion
**Solve it backwards — what would guarantee failure?**
Core question: *"What would make this fail for certain? Now design to avoid exactly those."*
Reach for it when: optimistic planning is hiding risk. List the failure modes, then turn each into a "never do." Pairs with `via-negativa`.

## second-order
**And then what? Follow the chain of consequences.**
Core question: *"This effect happens — and then what does *that* cause? And then?"*
Reach for it when: a choice looks good on its immediate effect but may compound badly (feedback loops, delayed costs, "seemed like a good idea at the time").

## occams-razor
**Prefer the explanation with the fewest unsupported assumptions.**
Core question: *"Which candidate fits all the facts while assuming the least?"*
Reach for it when: competing explanations or designs differ mainly in how much machinery they require. Simplest ≠ easiest; simplest = fewest moving parts that still fit *all* the facts.

## via-negativa
**Improve by removing, not adding.**
Core question: *"What can I delete such that the outcome gets better?"*
Reach for it when: the instinct is to add a feature/knob/branch. Subtraction often beats addition (maps directly to Simplicity-First: 200 LOC → 50). Pairs with `inversion`.

## opportunity-cost
**Every yes is a no to something else.**
Core question: *"What's the best alternative use of the time/money/attention this consumes — and is this worth more than that?"*
Reach for it when: something looks "affordable" in isolation. Compare to the *best* alternative, not any alternative, and count all resource types, not just money.

## 10-10-10
**Weigh a decision across three time horizons.**
Core question: *"How will this look in 10 minutes, 10 months, 10 years?"*
Reach for it when: present bias is in play — short-term discomfort vs. lasting outcome. Reveals where short-term pain buys long-term gain (or vice versa).

## 5-whys
**Drill past symptoms to the root cause.**
Core question: *"Why does this happen?" — then ask why of that answer, ~5 times, until the root is actionable.*
Reach for it when: fixing a recurring problem. Stop at the first cause you can actually intervene on; don't regress infinitely. Intervene at the root so it stops recurring.

## eisenhower-matrix
**Sort by urgent × important.**
Core question: *"Is this important? Is it urgent?" → Do / Schedule / Delegate / Eliminate.*
Reach for it when: a backlog or to-do set feels overwhelming. Q2 (important, not urgent) is the lane that usually gets starved; Q4 is permission to drop.

## one-thing
**Find the single domino that knocks down the rest.**
Core question: *"What's the ONE thing such that doing it makes everything else easier or unnecessary?"*
Reach for it when: many tasks compete and you need leverage, not just a sorted list. Look for the action that *enables or eliminates* others — not merely the most important one.

## pareto
**The vital few (~20%) drive most of the result (~80%).**
Core question: *"Which small set of factors accounts for most of the outcome — and what can I safely ignore?"*
Reach for it when: effort is spread thin across many factors. Rank by impact, find the cutoff, name what to deprioritize explicitly.

## swot
**Map internal strengths/weaknesses against external opportunities/threats.**
Core question: *"What do I control (strengths/weaknesses) vs. not (opportunities/threats), and what strategy connects them?"*
Reach for it when: assessing a position or strategy. The value is in the cross-strategies (use a strength to capture an opportunity; mitigate a weakness against a threat), not the four lists alone.
