export const meta = {
  name: 'gauntlet',
  description: 'Run an engineering goal through a Co-Scientist-style gauntlet: generate diverse approaches, critique with tools, Elo-tournament via pairwise debate, evolve the winners, and loop until the best approaches stabilize.',
  whenToUse: 'Hard, wide-open, high-stakes goals where you want the best possible implementation approach and cost is no object. The heavy sibling of /brainstorm.',
  phases: [
    { title: 'Research', detail: 'phase-0 grounding survey of repo + vault + web (skip with args.noResearch)' },
    { title: 'Generate', detail: 'diverse approach generators, one per lens' },
    { title: 'Reflect', detail: 'tool-grounded critique of each new approach' },
    { title: 'Rank', detail: 'Elo tournament via pairwise scientific debate' },
    { title: 'Evolve', detail: 'refine top approaches into new contenders' },
    { title: 'Meta-review', detail: 'synthesize recurring failures + final overview' },
    { title: 'Dismantle', detail: 'break the winning roadmap into atomic, verifiable build steps' },
    { title: 'Verify', detail: 'adversarially fact-check each build step (tools + 2 sources); skip with args.skipVerify' },
  ],
}

// ---------------------------------------------------------------------------
// Config (from args)
// ---------------------------------------------------------------------------
// Tolerate args arriving as a JSON string (some harness paths don't pre-parse).
let _a = args
if (typeof _a === 'string') {
  try { _a = JSON.parse(_a) } catch { _a = { goal: _a } }
}
const GOAL = (_a && _a.goal) ? String(_a.goal) : ''
const CONSTRAINTS = (_a && _a.constraints) ? String(_a.constraints) : 'none stated'
const CRITERIA = [
  'Correctness — does it actually achieve the goal?',
  'Reproducibility — deterministic, re-runnable?',
  'User control — can the CEO steer / override it?',
  'Speed — wall-clock to ship?',
  'Cost — token / compute / $?',
  'Maintainability — survives future edits?',
  'Simplicity — fewest moving parts?',
  'Vendor independence — portable off any one provider?',
].join('\n')

if (!GOAL) {
  return { error: 'No goal provided. Invoke with args: { goal: "..." }.' }
}

// budget-scaled depth; defaults when no token target is set
const MAX_ROUNDS = budget.total
  ? Math.min(6, Math.max(2, Math.floor(budget.total / 150000)))
  : 4
const LENS_N = budget.total
  ? Math.min(6, Math.max(3, Math.floor(budget.total / 120000)))
  : 4

// Round-1 generation lenses — genuinely different strategies (paper: a diverse
// set of generation strategies contributes to correct hypotheses).
const LENSES = [
  { key: 'prior-art', instr: 'Search the repo, the agentos-vault/, and the web for how this kind of thing is conventionally done. Propose the well-trodden, grounded approach and cite what you found.' },
  { key: 'first-principles', instr: 'Ignore convention. Derive an approach from the fundamentals of the goal itself.' },
  { key: 'simplest-thing', instr: 'Propose the simplest thing that could possibly work — fewest moving parts, via negativa.' },
  { key: 'risk-first', instr: 'Invert: ask what would guarantee failure here, then design an approach specifically to avoid those failure modes.' },
  { key: 'constraint-driven', instr: 'Optimize hardest for the top evaluation criteria and the stated constraints, even at the cost of elegance.' },
  { key: 'out-of-box', instr: 'Generate a divergent, unconventional approach most people would not consider.' },
]
const activeLenses = LENSES.slice(0, LENS_N)

// Rounds > 1 do a lighter expansion generation; Evolution does the heavy lifting.
const EXPANSION_LENSES = [
  { key: 'expansion', instr: 'Review what has already been proposed and the prior-round feedback, then explore a genuinely UNEXPLORED region of the approach space.' },
  { key: 'out-of-box', instr: 'Move away from the current cluster of ideas and generate a divergent, unconventional approach.' },
]

// ---------------------------------------------------------------------------
// Structured-output schemas
// ---------------------------------------------------------------------------
const APPROACHES = {
  type: 'object',
  properties: {
    approaches: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '1-4 word evocative name' },
          sketch: { type: 'string', description: '2-4 sentences: what it actually is' },
          key_moves: { type: 'array', items: { type: 'string' } },
          risks: { type: 'array', items: { type: 'string' } },
        },
        required: ['name', 'sketch'],
      },
    },
  },
  required: ['approaches'],
}

const VERDICT = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'weak', 'fail'] },
    correctness_risk: { type: 'string' },
    novelty_note: { type: 'string' },
    feasibility: { type: 'string' },
    kill_reason: { type: 'string', description: 'one sentence; required when verdict is fail' },
  },
  required: ['verdict'],
}

const DEBATE = {
  type: 'object',
  properties: {
    winner: { type: 'string', enum: ['A', 'B'] },
    decisive_criterion: { type: 'string' },
    rationale: { type: 'string' },
  },
  required: ['winner', 'rationale'],
}

const META = {
  type: 'object',
  properties: {
    recurring_failures: { type: 'array', items: { type: 'string' } },
    guidance_for_next_round: { type: 'string' },
    overview: { type: 'string', description: 'synthesized implementation overview of the current top approaches' },
  },
  required: ['recurring_failures', 'guidance_for_next_round'],
}

// Phase-0 research brief (C2): grounds every generator, not just the prior-art lens.
const RESEARCH = {
  type: 'object',
  properties: {
    brief: { type: 'string', description: 'one-paragraph lay of the land — what already exists' },
    prior_art: { type: 'array', items: { type: 'string' }, description: 'concrete things found + where (file:line / URL)' },
    open_questions: { type: 'array', items: { type: 'string' } },
    constraints_found: { type: 'array', items: { type: 'string' } },
  },
  required: ['brief'],
}

// Dismantle: the winning roadmap broken into atomic, independently-verifiable steps.
const STEPS = {
  type: 'object',
  properties: {
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          step: { type: 'string', description: 'one concrete build action' },
          claims: { type: 'array', items: { type: 'string' }, description: 'factual assumptions this step depends on (API/file/behavior/external fact)' },
          depends_on: { type: 'string', description: 'prior step(s) this needs, if any' },
        },
        required: ['step'],
      },
    },
  },
  required: ['steps'],
}

// Verify: adversarial fact-check verdict for one build step.
const VSTEP = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['verified', 'needs-work', 'falsified'] },
    evidence: { type: 'string', description: 'what tools showed — file:line or URL' },
    failure_mode: { type: 'string', description: 'the single most likely way this step breaks' },
    fix: { type: 'string', description: 'smallest change to de-risk it' },
    sources: { type: 'array', items: { type: 'string' }, description: 'the >=2 sources used for any external claim' },
  },
  required: ['verdict'],
}

// ---------------------------------------------------------------------------
// Pool + helpers (Proximity = plain JS; Elo math; deterministic pairing)
// ---------------------------------------------------------------------------
let pool = []
let nextId = 1
let researchBrief = '' // filled by phase-0 Research (C2); injected into every generator

function addApproaches(arr, origin) {
  const entries = (arr || []).filter(Boolean).map((a) => ({
    id: nextId++,
    name: a.name,
    sketch: a.sketch,
    key_moves: a.key_moves || [],
    risks: a.risks || [],
    elo: 1200,
    origin: origin,
    lens: a.lens || null, // which generation lens produced this approach (HB3)
    alive: true,
    kill_reason: null,
  }))
  for (const e of entries) pool.push(e)
  return entries
}

// Proximity agent → cheap token-Jaccard dedup (paper uses an embedding graph;
// the harness docs recommend doing dedup in plain code).
function tokens(a) {
  return (((a && a.name) || '') + ' ' + ((a && a.sketch) || ''))
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
}
function jaccard(a, b) {
  const A = new Set(a)
  const B = new Set(b)
  let inter = 0
  A.forEach((x) => { if (B.has(x)) inter++ })
  const union = new Set([...A, ...B]).size
  return union ? inter / union : 0
}
function dedupe(fresh, existing) {
  const kept = []
  const seen = existing.map(tokens)
  for (const f of fresh) {
    const ft = tokens(f)
    const dupExisting = seen.some((s) => jaccard(ft, s) > 0.6)
    const dupKept = kept.some((k) => jaccard(ft, tokens(k)) > 0.6)
    if (!dupExisting && !dupKept) {
      kept.push(f)
      seen.push(ft)
    }
  }
  return kept
}

function expected(ra, rb) {
  return 1 / (1 + Math.pow(10, (rb - ra) / 400))
}
function applyElo(a, b, winnerIsA) {
  const K = 24
  const ea = expected(a.elo, b.elo)
  const sa = winnerIsA ? 1 : 0
  a.elo = a.elo + K * (sa - ea)
  b.elo = b.elo + K * ((1 - sa) - (1 - ea))
}

// Deterministic pairing (no Math.random): new-vs-top + adjacent-in-ranking.
function buildPairs(parts, freshIds) {
  const list = []
  const seen = new Set()
  const key = (x, y) => (x.id < y.id ? x.id + '-' + y.id : y.id + '-' + x.id)
  for (const p of parts) {
    if (freshIds.has(p.id)) {
      const top = parts.find((q) => q.id !== p.id)
      if (top) {
        const k = key(p, top)
        if (!seen.has(k)) { seen.add(k); list.push([p, top]) }
      }
    }
  }
  for (let i = 0; i + 1 < parts.length; i++) {
    const k = key(parts[i], parts[i + 1])
    if (!seen.has(k)) { seen.add(k); list.push([parts[i], parts[i + 1]]) }
  }
  return list
}

function aliveRanked() {
  return pool.filter((p) => p.alive).sort((a, b) => b.elo - a.elo)
}

// ---------------------------------------------------------------------------
// Prompt builders
// ---------------------------------------------------------------------------
function genPrompt(lens, digest, knownPool) {
  const known = knownPool.length
    ? '\n\nApproaches already proposed (do NOT repeat — go somewhere new):\n' +
      knownPool.map((p) => '- ' + p.name + ': ' + p.sketch).join('\n')
    : ''
  const fb = digest ? '\n\nFeedback from prior rounds (avoid these recurring failures):\n' + digest : ''
  return `You are the GENERATION agent in a brainstorming gauntlet. You think through ONE lens only.

GOAL: ${GOAL}
CONSTRAINTS: ${CONSTRAINTS}
EVALUATION CRITERIA (priority order, highest first):
${CRITERIA}

YOUR LENS — ${lens.key}: ${lens.instr}

Produce 2-3 DISTINCT candidate implementation approaches through this lens. For each give: a short evocative name (1-4 words), a 2-4 sentence sketch of what it actually is, 2-4 concrete key_moves (the steps that matter), and 1-3 risks. Ground your claims in reality — if you assert that prior art or a library exists, use Read/Grep/WebSearch to verify first. Never invent libraries, files, or APIs.${researchBrief ? '\n\n' + researchBrief : ''}${known}${fb}

Return ONLY the structured object.`
}

function reflectPrompt(a) {
  return `You are the REFLECTION agent — a skeptical senior reviewer. Critique ONE proposed approach against the goal.

GOAL: ${GOAL}
CONSTRAINTS: ${CONSTRAINTS}
CRITERIA (priority order): ${CRITERIA}

APPROACH "${a.name}": ${a.sketch}
Key moves: ${(a.key_moves || []).join('; ')}
Stated risks: ${(a.risks || []).join('; ')}

You MUST use tools before judging: Grep/Read the repo to check whether this approach fits the existing code and whether its claims hold; use WebSearch to check feasibility and whether any "novel" claim is actually already standard practice. A critic without tools hallucinates novelty — do not be that critic.

Decide verdict: "pass" (sound and feasible), "weak" (real but flawed or risky), or "fail" (incorrect, infeasible, violates a hard constraint, or solves the wrong problem). If "fail", give a one-sentence kill_reason. Fill correctness_risk, novelty_note, and feasibility briefly. Return ONLY the structured object.`
}

function debatePrompt(a, b) {
  return `You are the RANKING agent running a tournament match. Hold a brief internal scientific debate between two approaches, then declare a winner.

GOAL: ${GOAL}
CONSTRAINTS: ${CONSTRAINTS}
CRITERIA (priority order — higher criteria break ties first):
${CRITERIA}

APPROACH A "${a.name}": ${a.sketch}
APPROACH B "${b.name}": ${b.sketch}

Argue both sides for 2-3 turns, attacking each on the criteria in priority order. Then pick the winner: the approach more likely to achieve the goal well, judged top-criterion-first. Name the decisive_criterion that settled it and give a one-sentence rationale. Judge on merit, not on the order they were presented. Return ONLY the structured object (winner = "A" or "B").`
}

function evolvePrompt(topK, digest) {
  return `You are the EVOLUTION agent. Improve the current top approaches by creating NEW ones. You never edit the originals — your offspring must win on their own in the tournament.

GOAL: ${GOAL}
CONSTRAINTS: ${CONSTRAINTS}
CRITERIA (priority order): ${CRITERIA}

TOP APPROACHES:
${topK.map((p, i) => (i + 1) + '. "' + p.name + '" (elo ' + Math.round(p.elo) + '): ' + p.sketch).join('\n')}
${digest ? '\nRecurring failures to fix:\n' + digest : ''}

Use these strategies: COMBINE the best aspects of two top approaches; SIMPLIFY one to its essential core; GROUND one better (fix a weak assumption, cite real prior art via WebSearch/Read); or go OUT-OF-BOX with a divergent variant. Produce 2-3 new approaches with the same fields as generation.${researchBrief ? '\n\n' + researchBrief : ''} Return ONLY the structured object.`
}

// Phase-0 research (C2): survey before anyone proposes, so the gauntlet doesn't reinvent prior art.
function researchPrompt() {
  return `You are the RESEARCH agent — phase 0 of a gauntlet. Before any approach is proposed, survey what already exists so the gauntlet does not reinvent prior art or contradict the codebase.

GOAL: ${GOAL}
CONSTRAINTS: ${CONSTRAINTS}

Use tools: Grep/Read the repo and agentos-vault/ for existing implementations, prior decisions, and constraints; use WebSearch (sparingly) for external prior art, libraries, and known approaches. Do NOT propose a solution — you are grounding the field, not playing it. Return: brief (the lay of the land in one paragraph — what already exists), prior_art (concrete things found WITH where: file:line or URL), open_questions (the 3 most important unknowns the gauntlet must resolve), constraints_found (hard limits discovered). Return ONLY the structured object.`
}

// Dismantle (verification cycle): break the winning roadmap into atomic verifiable steps. Builds nothing.
function dismantlePrompt(winner, overview) {
  return `You are the DISMANTLE agent. Take the WINNING approach and break its build into atomic, independently-verifiable steps. You build NOTHING — you produce the checklist the next phase will fact-check.

GOAL: ${GOAL}
WINNING APPROACH "${winner.name}": ${winner.sketch}
Key moves: ${(winner.key_moves || []).join('; ')}
Synthesized overview / build instructions: ${overview || '(none — derive steps from the sketch + key moves)'}

Decompose into the ordered, concrete build steps someone would actually execute. For EACH step, list the factual CLAIMS it silently depends on — a library/API exists and behaves as assumed, a file/seam exists in our repo, a performance or behavior assumption, an external fact, a version. These claims are exactly what gets fact-checked next, so surface the load-bearing ones. Return ONLY the structured object { steps: [{ step, claims, depends_on }] }.`
}

// Verify (verification cycle): adversarially fact-check ONE build step. Fail-closed.
function verifyStepPrompt(s, winner) {
  return `You are the VERIFY agent — an adversarial fact-checker. Your job is to FALSIFY this build step, not wave it through. Nothing is built yet; we are de-risking the plan so it has the best possible chance of working.

GOAL: ${GOAL}
APPROACH: "${winner.name}".
BUILD STEP: ${s.step}
CLAIMS THIS STEP DEPENDS ON:
${(s.claims || []).map((c, i) => (i + 1) + '. ' + c).join('\n') || '(none stated — that absence is itself a gap to flag)'}

You MUST use tools: Grep/Read the repo + agentos-vault/ to confirm any claim about OUR code/seams/files; WebSearch to confirm any external fact, library, API signature, or behavior — and require TWO independent sources before treating an external "fact" as true (the verify-claim rule). Hunt specifically for: APIs/files/libraries that do not exist or behave differently than assumed, hidden dependencies, version mismatches, assumptions our actual code contradicts, and the single thing most likely to make this step fail in practice.

Verdict: "verified" (claims tool-confirmed), "needs-work" (real but a claim is unconfirmed/risky — say what to confirm), or "falsified" (a load-bearing claim is wrong or nonexistent — the step will not work as written). DEFAULT to needs-work or falsified when you cannot confirm; never pass on faith. Fill evidence (what tools showed, with file:line or URL), failure_mode (most likely break), fix (smallest de-risking change), sources (the >=2 used for external claims). Return ONLY the structured object.`
}

function metaPrompt(debateLog) {
  const top = aliveRanked().slice(0, 4)
  return `You are the META-REVIEW agent. Synthesize patterns from this round to steer the next one.

GOAL: ${GOAL}

Tournament results this round:
${debateLog.length ? debateLog.map((d) => '- ' + d).join('\n') : '(no matches this round)'}

Current top approaches:
${top.map((p, i) => (i + 1) + '. "' + p.name + '" (elo ' + Math.round(p.elo) + '): ' + p.sketch).join('\n')}

Provide: (1) recurring_failures — failure patterns that keep recurring across critiques and debates, so future generation avoids them; (2) guidance_for_next_round — one short paragraph steering the next round toward unexplored, higher-quality directions; (3) overview — a synthesized implementation overview of the current top approaches: what the best path looks like, the key trade-off, and what to validate first. Return ONLY the structured object.`
}

// ---------------------------------------------------------------------------
// Supervisor loop
// ---------------------------------------------------------------------------
log(`Gauntlet starting — goal: "${GOAL.slice(0, 80)}" | max rounds ${MAX_ROUNDS} | ${activeLenses.length} lenses`)

// Phase 0 — RESEARCH (C2): ground the whole gauntlet before any approach is proposed.
const DO_RESEARCH = !(_a && _a.noResearch)
if (DO_RESEARCH) {
  phase('Research')
  const rb = await agent(researchPrompt(), { label: 'research', phase: 'Research', schema: RESEARCH })
  if (rb && rb.brief) {
    researchBrief = 'PHASE-0 RESEARCH BRIEF (survey this before you propose — do not reinvent it):\n' + rb.brief +
      ((rb.prior_art && rb.prior_art.length) ? '\nPrior art already found:\n- ' + rb.prior_art.join('\n- ') : '') +
      ((rb.constraints_found && rb.constraints_found.length) ? '\nConstraints found:\n- ' + rb.constraints_found.join('\n- ') : '') +
      ((rb.open_questions && rb.open_questions.length) ? '\nOpen questions to resolve:\n- ' + rb.open_questions.join('\n- ') : '')
    log(`Research brief ready — ${(rb.prior_art || []).length} prior-art hits, ${(rb.open_questions || []).length} open questions`)
  }
}

phase('Generate')
const g1 = await parallel(
  activeLenses.map((L) => () =>
    agent(genPrompt(L, '', []), { label: 'gen:' + L.key, phase: 'Generate', schema: APPROACHES })
  )
)
// Tag each approach with its generation lens BEFORE the flatten — g1 is aligned
// 1:1 with activeLenses (parallel preserves order; nulls map to []), so the lens
// key would otherwise be lost at the flatMap. (HB3: make "which lens won" legible.)
let toReflect = addApproaches(
  dedupe(
    g1.flatMap((r, i) =>
      (r && r.approaches)
        ? r.approaches.map((a) => ({ ...a, lens: activeLenses[i].key }))
        : []),
    pool),
  'gen-r1'
)

let metaDigest = ''
let finalMeta = { overview: '', recurring_failures: [], guidance_for_next_round: '' }
let round = 1
let stable = 0
let lastTopId = null

while (true) {
  // Round > 1: light expansion generation, seeded with meta feedback + pool.
  if (round > 1) {
    phase('Generate')
    const gx = await parallel(
      EXPANSION_LENSES.map((L) => () =>
        agent(genPrompt(L, metaDigest, pool), { label: 'gen:' + L.key + ':r' + round, phase: 'Generate', schema: APPROACHES })
      )
    )
    const newGen = addApproaches(
      dedupe(
        gx.flatMap((r, i) =>
          (r && r.approaches)
            ? r.approaches.map((a) => ({ ...a, lens: EXPANSION_LENSES[i].key }))
            : []),
        pool),
      'gen-r' + round
    )
    toReflect = toReflect.concat(newGen)
  }

  // REFLECT (tool-grounded) — kill flawed/infeasible/fake-novel contenders.
  phase('Reflect')
  if (toReflect.length) {
    const verds = (await parallel(
      toReflect.map((f) => () =>
        agent(reflectPrompt(f), { label: 'reflect:' + f.name, phase: 'Reflect', schema: VERDICT })
          .then((v) => ({ id: f.id, v: v }))
      )
    )).filter(Boolean)
    for (const item of verds) {
      const p = pool.find((x) => x.id === item.id)
      if (p && item.v && item.v.verdict === 'fail') {
        p.alive = false
        p.kill_reason = item.v.kill_reason || 'failed reflection'
      }
    }
  }

  // RANK — Elo tournament over the alive set (capped participants).
  phase('Rank')
  const parts = aliveRanked().slice(0, 8)
  const freshIds = new Set(toReflect.map((f) => f.id))
  const pairList = buildPairs(parts, freshIds)
  const debateLog = []
  if (pairList.length) {
    const debates = (await parallel(
      pairList.map(([a, b]) => () =>
        agent(debatePrompt(a, b), { label: 'debate', phase: 'Rank', schema: DEBATE })
          .then((d) => ({ a: a, b: b, d: d }))
      )
    )).filter(Boolean)
    for (const m of debates) {
      if (!m.d) continue
      const winnerIsA = m.d.winner === 'A'
      applyElo(m.a, m.b, winnerIsA)
      debateLog.push(m.a.name + ' vs ' + m.b.name + ' → ' + (winnerIsA ? m.a.name : m.b.name) +
        (m.d.decisive_criterion ? ' [' + m.d.decisive_criterion + ']' : '') + ': ' + (m.d.rationale || ''))
    }
  }

  // META-REVIEW — recurring patterns → feedback appended to next-round prompts.
  phase('Meta-review')
  const meta = await agent(metaPrompt(debateLog), { label: 'meta:r' + round, phase: 'Meta-review', schema: META })
  if (meta) {
    metaDigest = (meta.guidance_for_next_round || '') +
      '\nKnown recurring failures:\n- ' + (meta.recurring_failures || []).join('\n- ')
    finalMeta = meta
  }

  // CONVERGENCE — top unchanged AND no new contender broke into top-3.
  const ranked = aliveRanked()
  const top = ranked[0]
  const top3 = ranked.slice(0, 3).map((p) => p.id)
  const newInTop3 = toReflect.some((f) => top3.indexOf(f.id) !== -1)
  if (top && lastTopId === top.id && !newInTop3) stable++
  else stable = 0
  lastTopId = top ? top.id : null
  log(`Round ${round}: ${ranked.length} alive · top="${top ? top.name : '—'}" elo=${top ? Math.round(top.elo) : 0} · stable=${stable}`)

  round++
  const lowBudget = budget.total && budget.remaining() < 60000
  if (stable >= 2 || round > MAX_ROUNDS || lowBudget) break

  // EVOLVE — refine top-K into new contenders for the next round.
  phase('Evolve')
  const topK = aliveRanked().slice(0, 3)
  let evolved = []
  if (topK.length) {
    const ev = await agent(evolvePrompt(topK, metaDigest), { label: 'evolve:r' + (round - 1), phase: 'Evolve', schema: APPROACHES })
    if (ev && ev.approaches) {
      // Offspring combine/simplify/ground multiple parents — no single lens; tag honestly.
      evolved = addApproaches(
        dedupe(ev.approaches.map((a) => ({ ...a, lens: 'evolve' })), pool),
        'evolve-r' + (round - 1))
    }
  }
  toReflect = evolved
}

// ---------------------------------------------------------------------------
// VERIFICATION CYCLE — dismantle the winning roadmap, adversarially fact-check
// each build step (tools + >=2 sources). Builds nothing; de-risks the plan.
// Skip with args.skipVerify. The "run the cycle through again" step.
// ---------------------------------------------------------------------------
const DO_VERIFY = !(_a && _a.skipVerify)
let verification = null
const winnerForVerify = aliveRanked()[0]
if (DO_VERIFY && winnerForVerify) {
  phase('Dismantle')
  const dis = await agent(dismantlePrompt(winnerForVerify, finalMeta.overview),
    { label: 'dismantle', phase: 'Dismantle', schema: STEPS })
  const steps = (dis && dis.steps) ? dis.steps : []
  log(`Dismantled winner "${winnerForVerify.name}" into ${steps.length} build steps to fact-check.`)

  phase('Verify')
  const ledger = (await parallel(
    steps.map((s, i) => () =>
      agent(verifyStepPrompt(s, winnerForVerify),
        { label: 'verify:' + String(s.step || ('step' + i)).slice(0, 32), phase: 'Verify', schema: VSTEP })
        .then((v) => ({ step: s.step, claims: s.claims || [], depends_on: s.depends_on || '', verdict: v }))
    )
  )).filter(Boolean)

  const falsified = ledger.filter((x) => x.verdict && x.verdict.verdict === 'falsified')
  const needsWork = ledger.filter((x) => x.verdict && x.verdict.verdict === 'needs-work')
  const verified = ledger.filter((x) => x.verdict && x.verdict.verdict === 'verified')
  verification = {
    winner: winnerForVerify.name,
    steps_total: ledger.length,
    verified: verified.length,
    needs_work: needsWork.length,
    falsified: falsified.length,
    ready: falsified.length === 0 && ledger.length > 0,
    ledger: ledger.map((x) => ({
      step: x.step,
      verdict: x.verdict ? x.verdict.verdict : 'unknown',
      failure_mode: x.verdict ? x.verdict.failure_mode : '',
      fix: x.verdict ? x.verdict.fix : '',
      evidence: x.verdict ? x.verdict.evidence : '',
      sources: x.verdict ? (x.verdict.sources || []) : [],
    })),
  }
  log(`Verification: ${ledger.length} steps · ${verified.length} verified · ${needsWork.length} need work · ${falsified.length} falsified · ready=${verification.ready}`)
}

// ---------------------------------------------------------------------------
// Result (the invoking session writes this to .gsd/plans/<slice-id>-gauntlet.md)
// ---------------------------------------------------------------------------
const finalRanked = aliveRanked()
const killed = pool.filter((p) => !p.alive).map((p) => ({ name: p.name, kill_reason: p.kill_reason }))
// Distinct generation lenses that produced any approach this run (HB3: legible provenance).
const lensesApplied = [...new Set(pool.map((p) => p.lens).filter(Boolean))]
log(`Gauntlet done — ${round - 1} rounds, ${finalRanked.length} approaches survive, ${killed.length} killed. Lenses applied: ${lensesApplied.join(', ') || '(none tagged)'}`)

return {
  goal: GOAL,
  constraints: CONSTRAINTS,
  rounds_run: round - 1,
  converged: stable >= 2,
  lenses_applied: lensesApplied,
  ranked: finalRanked.map((p) => ({
    name: p.name,
    sketch: p.sketch,
    key_moves: p.key_moves,
    risks: p.risks,
    elo: Math.round(p.elo),
    origin: p.origin,
    lens: p.lens || null,
  })),
  overview: finalMeta.overview || '',
  recurring_failures: finalMeta.recurring_failures || [],
  killed: killed,
  verification: verification,
}
