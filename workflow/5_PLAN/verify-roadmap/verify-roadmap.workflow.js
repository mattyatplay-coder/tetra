export const meta = {
  name: 'verify-roadmap',
  description: 'Dismantle a completed roadmap / build-instruction doc into atomic steps and adversarially fact-check each one (tools + >=2 sources). De-risks a plan BEFORE any building — it builds nothing. The standalone sibling of the gauntlet verification cycle.',
  phases: [
    { title: 'Dismantle', detail: 'parse the roadmap into atomic, independently-verifiable build steps' },
    { title: 'Verify', detail: 'adversarially fact-check each step with tools + >=2 sources' },
    { title: 'Synthesize', detail: 'readiness verdict + ranked blockers' },
  ],
}

// Workflows have NO filesystem access — the calling session Reads the roadmap and
// passes its full markdown as args.roadmap. Be robust to args arriving as a JSON
// STRING (a documented Workflow footgun) rather than an object.
let A = args
if (typeof A === 'string') { try { A = JSON.parse(A) } catch (e) { A = {} } }
A = A || {}
const ROADMAP = A.roadmap ? String(A.roadmap) : ''
const GOAL = A.goal ? String(A.goal) : '(not stated — infer the intent from the roadmap itself)'
const FOCUS = A.focus ? String(A.focus) : ''

log(`verify-roadmap: args type=${typeof args}, roadmap_len=${ROADMAP.length}, goal_set=${!!A.goal}`)

if (!ROADMAP) {
  return { error: 'No roadmap text. Invoke with args: { roadmap: "<full markdown>", goal?: "...", focus?: "..." }. Workflows cannot read files — the calling session must Read the roadmap and pass its text.' }
}

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------
const STEPS = {
  type: 'object',
  properties: {
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          step: { type: 'string', description: 'one concrete build action drawn from the roadmap' },
          section: { type: 'string', description: 'which milestone/section of the roadmap it came from' },
          claims: { type: 'array', items: { type: 'string' }, description: 'factual assumptions this step depends on (API/file/behavior/external fact/version)' },
        },
        required: ['step'],
      },
    },
  },
  required: ['steps'],
}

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

const SUMMARY = {
  type: 'object',
  properties: {
    readiness: { type: 'string', enum: ['ready', 'ready-with-fixes', 'not-ready'] },
    headline: { type: 'string', description: 'one sentence on whether this plan is safe to build' },
    top_blockers: { type: 'array', items: { type: 'string' }, description: 'the falsified / highest-risk steps, ranked' },
    recommendation: { type: 'string', description: 'what to fix or confirm before building' },
  },
  required: ['readiness', 'headline'],
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------
function dismantlePrompt() {
  return `You are the DISMANTLE agent. Read a completed roadmap / build-instruction document and break it into atomic, independently-verifiable build steps. You build NOTHING — you produce the checklist the next phase fact-checks.

GOAL / INTENT: ${GOAL}
${FOCUS ? 'FOCUS (only dismantle this part): ' + FOCUS + '\n' : ''}
ROADMAP DOCUMENT:
"""
${ROADMAP.slice(0, 60000)}
"""

For each concrete build action in the roadmap, emit a step. For EACH step list: section (which milestone/heading it came from) and claims — the load-bearing factual assumptions it depends on (a library/API/tool exists and behaves as assumed, a file/seam/path exists in our repo, a performance/behavior assumption, an external fact, a version pin). Skip prose that is not a build action. Surface the assumptions the roadmap states as fact but has not proven. Return ONLY the structured object { steps: [{ step, section, claims }] }.`
}

function verifyStepPrompt(s) {
  return `You are the VERIFY agent — an adversarial fact-checker. Your job is to FALSIFY this build step, not wave it through. Nothing is built yet; we are de-risking the plan so it has the best possible chance of working.

GOAL / INTENT: ${GOAL}
ROADMAP SECTION: ${s.section || '(unspecified)'}
BUILD STEP: ${s.step}
CLAIMS THIS STEP DEPENDS ON:
${(s.claims || []).map((c, i) => (i + 1) + '. ' + c).join('\n') || '(none stated — that absence is itself a gap to flag)'}

You MUST use tools: Grep/Read the repo + agentos-vault/ to confirm any claim about OUR code/seams/files/paths; WebSearch to confirm any external fact, library, API signature, or behavior — and require TWO independent sources before treating an external "fact" as true (the verify-claim rule). Hunt specifically for: APIs/files/libraries/tools that do not exist or behave differently than assumed, hidden dependencies, version mismatches, assumptions our actual code contradicts, and the single thing most likely to make this step fail in practice.

Verdict: "verified" (claims tool-confirmed), "needs-work" (real but a claim is unconfirmed/risky — say what to confirm), or "falsified" (a load-bearing claim is wrong or nonexistent — the step will not work as written). DEFAULT to needs-work or falsified when you cannot confirm; never pass on faith. Fill evidence (what tools showed, with file:line or URL), failure_mode (most likely break), fix (smallest de-risking change), sources (the >=2 used for external claims). Return ONLY the structured object.`
}

function summaryPrompt(ledger) {
  const lines = ledger.map((x, i) =>
    (i + 1) + '. [' + (x.verdict ? x.verdict.verdict : '?') + '] ' + x.step +
    (x.verdict && x.verdict.failure_mode ? ' — failure: ' + x.verdict.failure_mode : '')
  ).join('\n')
  return `You are the SYNTHESIS agent. Given the per-step fact-check ledger of a build roadmap, deliver a readiness verdict.

GOAL / INTENT: ${GOAL}

LEDGER:
${lines || '(no steps verified)'}

Decide readiness: "ready" (no falsified steps, risks minor), "ready-with-fixes" (no falsified, but needs-work items must be confirmed first), or "not-ready" (>=1 falsified load-bearing step). Give a one-sentence headline, top_blockers (the falsified/highest-risk steps ranked), and a recommendation (what to fix or confirm before building). Return ONLY the structured object.`
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------
log(`verify-roadmap — dismantling ${ROADMAP.length} chars of roadmap`)

phase('Dismantle')
const dis = await agent(dismantlePrompt(), { label: 'dismantle', phase: 'Dismantle', schema: STEPS })
const steps = (dis && dis.steps) ? dis.steps : []
log(`Dismantled into ${steps.length} build steps to fact-check.`)

if (!steps.length) {
  return { error: 'No build steps extracted from the roadmap. Is it a real build/roadmap doc?', goal: GOAL }
}

phase('Verify')
const ledger = (await parallel(
  steps.map((s, i) => () =>
    agent(verifyStepPrompt(s), { label: 'verify:' + String(s.step || ('step' + i)).slice(0, 32), phase: 'Verify', schema: VSTEP })
      .then((v) => ({ step: s.step, section: s.section || '', claims: s.claims || [], verdict: v }))
  )
)).filter(Boolean)

const verified = ledger.filter((x) => x.verdict && x.verdict.verdict === 'verified')
const needsWork = ledger.filter((x) => x.verdict && x.verdict.verdict === 'needs-work')
const falsified = ledger.filter((x) => x.verdict && x.verdict.verdict === 'falsified')
log(`Verify: ${ledger.length} steps · ${verified.length} verified · ${needsWork.length} need work · ${falsified.length} falsified`)

phase('Synthesize')
const summary = await agent(summaryPrompt(ledger), { label: 'synthesize', phase: 'Synthesize', schema: SUMMARY })

return {
  goal: GOAL,
  steps_total: ledger.length,
  verified: verified.length,
  needs_work: needsWork.length,
  falsified: falsified.length,
  ready: falsified.length === 0 && ledger.length > 0,
  summary: summary || null,
  ledger: ledger.map((x) => ({
    step: x.step,
    section: x.section,
    verdict: x.verdict ? x.verdict.verdict : 'unknown',
    failure_mode: x.verdict ? x.verdict.failure_mode : '',
    fix: x.verdict ? x.verdict.fix : '',
    evidence: x.verdict ? x.verdict.evidence : '',
    sources: x.verdict ? (x.verdict.sources || []) : [],
  })),
}
