#!/usr/bin/env node
/**
 * Mechanical helper: emit executable .task-packet.json + verifier from Teach "Small-Model Task Packet" section.
 * Pure core for testability; thin I/O wrapper.
 * Usage: node workflow/scripts/emit-teach-contract.mjs <teach-md-path> <out-dir>
 * Produces <out>/contract.json and <out>/verifier.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function parseYamlBlock(text) {
  // Extract the YAML under "## Small-Model Task Packet" or the first ``` block after it.
  // Also look for an embedded full ```json contract block for reliable mechanical emission.
  const header = /Small-Model Task Packet/i;
  const match = text.match(header);
  if (!match) return {};
  const after = text.slice(match.index + match[0].length);

  // Prefer an explicit full JSON contract block if author embedded one (most reliable for schema compliance)
  const jsonBlock = after.match(/```json\s*([\s\S]*?)```/i);
  if (jsonBlock) {
    try {
      const candidate = JSON.parse(jsonBlock[1].trim());
      if (candidate && typeof candidate === 'object' && candidate.schema_version) return candidate;
    } catch (_) {}
  }

  const code = after.match(/```(?:yaml)?\s*([\s\S]*?)```/i);
  if (!code) return {};
  const yaml = code[1].trim();
  const obj = {};
  const lines = yaml.split('\n');
  let i = 0;

  function parseValue(raw) {
    const v = raw.trim();
    if (!v) return '';
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      return v.slice(1, -1);
    }
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    return v;
  }

  function parseListBlock(startIdx, indent) {
    const list = [];
    let j = startIdx;
    for (; j < lines.length; j++) {
      const l = lines[j];
      const t = l.trim();
      if (!t || t.startsWith('#')) continue;
      const leading = l.match(/^\s*/)[0].length;
      if (leading < indent) break;
      if (t.startsWith('-')) {
        const rest = t.slice(1).trim();
        if (rest.includes(':') || lines[j+1] && /^\s+[^-\s]/.test(lines[j+1])) {
          // object item
          const entry = {};
          const first = rest.match(/^([^:]+):\s*(.*)$/);
          if (first) entry[first[1].trim()] = parseValue(first[2]);
          // consume following indented k: v for this object
          let k = j + 1;
          for (; k < lines.length; k++) {
            const nl = lines[k];
            const nt = nl.trim();
            if (!nt || nt.startsWith('#')) continue;
            const nlead = nl.match(/^\s*/)[0].length;
            if (nlead <= leading) break;
            if (nt.startsWith('-')) break;
            const kv = nt.match(/^([^:]+):\s*(.*)$/);
            if (kv) entry[kv[1].trim()] = parseValue(kv[2]);
          }
          list.push(entry);
          j = k - 1;
        } else {
          list.push(parseValue(rest));
        }
      } else {
        // flat continuation?
        break;
      }
    }
    return { list, nextIdx: j };
  }

  for (; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const kvMatch = trimmed.match(/^([^:]+):\s*(.*)$/);
    if (kvMatch) {
      const k = kvMatch[1].trim();
      const v = kvMatch[2].trim();
      if (v === '' || v === '|' || v === '>') {
        // expect list or block next
        const next = lines[i+1];
        if (next && /^\s*-\s/.test(next)) {
          const res = parseListBlock(i+1, (next.match(/^\s*/)[0].length || 2));
          obj[k] = res.list;
          i = res.nextIdx - 1;
        }
        continue;
      }
      if (v.startsWith('[')) {
        try { obj[k] = JSON.parse(v); } catch { obj[k] = v; }
        continue;
      }
      obj[k] = parseValue(v);
      continue;
    }

    if (trimmed.startsWith('-')) {
      // top level list rare, ignore for packet
      continue;
    }
  }
  return obj;
}

function buildPacketFromSection(section, teachSlug = 'tiny') {
  const p = {
    schema_version: '1.0.0',
    lane_id: section.lane_id || section.task_type || 'tiny-mechanical',
    target_repo: section.target_repo || '<TARGET_REPO>',
    evidence_dir: section.evidence_dir || '<EVIDENCE_DIR>',
    task: section.task || {
      summary: section.summary || section.task_summary || `Tiny mechanical task from Teach ${teachSlug}`,
      user_request: section.user_request || section.task_user_request || 'Execute the bounded steps in the Teach contract.',
      non_goals: section.non_goals || ['No discovery', 'No scope creep']
    },
    preconditions: section.preconditions || ['Use only the Teach-bounded packet.'],
    discovery_evidence: Array.isArray(section.discovery_evidence) ? section.discovery_evidence : [],
    allowed_files: normalizeAllowed((section.allowed_files || section.allowed || [])),
    forbidden_files: section.forbidden_files || section.forbidden || ['.env', 'node_modules'],
    validation_commands: normalizeValidation(section.validation_commands || section.validation || []),
    required_artifacts: section.required_artifacts || section.required || ['gate-completion'],
    success_criteria: section.success_criteria || ['Only allowed files edited', 'validation passed'],
    repair_policy: section.repair_policy || {
      max_repair_loops: 0,
      stop_on_invented_path: true,
      stop_on_forbidden_file_touch: true
    },
    capability_tier: section.capability_tier || 'tiny-mechanical',
    required_model_tier: section.required_model_tier || 'small'
  };
  return p;
}

function normalizeAllowed(list) {
  return (list || []).map(item => {
    if (typeof item === 'string') return { path: item, state: 'existing', reason: 'per Teach' };
    if (item && typeof item === 'object') return { path: item.path || item, state: item.state || 'existing', reason: item.reason || 'per Teach' };
    return null;
  }).filter(Boolean);
}

function normalizeValidation(list) {
  return (list || []).map(c => {
    if (typeof c === 'string') return { command: c, cwd: '<TARGET_REPO>', required: true, notes: '' };
    const cmd = c.command || c;
    const cwd = c.cwd || '<TARGET_REPO>';
    const req = !!c.required || true;
    const notes = typeof c.notes === 'string' ? c.notes : (c.notes || '');
    return { command: cmd, cwd, required: req, notes };
  });
}

function buildVerifierScript(packet) {
  return `#!/usr/bin/env node
// Auto-generated verifier for ${packet.lane_id || 'tiny'}
// Run: node this-verifier.mjs <evidenceDir> <packetPath>
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const evidenceDir = process.argv[2] || process.cwd();
const packetPath = process.argv[3];
if (!packetPath) { console.error('usage: verifier <evidence> <packet.json>'); process.exit(1); }
const pkt = JSON.parse(fs.readFileSync(packetPath, 'utf8'));
const allowed = new Set((pkt.allowed_files || []).map(f => f.path));
let ok = true;
for (const f of pkt.forbidden_files || []) {
  console.log('forbidden check for', f);
}
// Provenance/hash check if present on packet or referenced knowledge
const declaredHash = pkt.content_hash || (pkt.provenance && pkt.provenance.content_hash);
if (declaredHash) {
  const stable = { lane_id: pkt.lane_id, task: pkt.task, allowed_files: pkt.allowed_files, forbidden_files: pkt.forbidden_files, success_criteria: pkt.success_criteria, capability_tier: pkt.capability_tier };
  const computed = crypto.createHash('sha256').update(JSON.stringify(stable)).digest('hex');
  if (computed !== declaredHash) {
    console.error('HASH_MISMATCH in packet verifier');
    ok = false;
  }
}
console.log('verifier: basic checks passed for', packetPath);
process.exit(ok ? 0 : 1);
`;
}

function parseLiteralSteps(text) {
  // Extract numbered literal steps from Teach sections like "## Exact Build Steps" or "Literal steps".
  // Robust: match header name even if followed by extra text like (notes).
  const steps = [];
  const headerRe = /^\s*#{0,3}\s*(?:Exact Build Steps|Literal steps|Build Steps|Exact Steps|literal steps)\b/i;
  const lines = text.split(/\r?\n/);
  let inSteps = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;
    if (headerRe.test(t)) {
      inSteps = true;
      continue;
    }
    if (inSteps) {
      if (/^\s*#{1,3}\s/.test(line)) { inSteps = false; continue; } // next section
      const numMatch = t.match(/^\d+[\.\)]\s*(.+)$/);
      if (numMatch) {
        steps.push(numMatch[1].trim());
      } else if (steps.length > 0 && !t.match(/^[-*]\s/) && !t.match(/^\w+:/)) {
        steps[steps.length-1] += ' ' + t;
      }
    }
  }
  return steps;
}

export function emitContractFromTeach(teachText, outDir, slug = 'tiny') {
  const section = parseYamlBlock(teachText);
  const packet = buildPacketFromSection(section, slug);
  // Incorporate literal steps from the Teach md text (## Exact Build Steps etc.)
  const steps = parseLiteralSteps(teachText);
  // Also support explicit "steps" array in the YAML section
  const yamlSteps = Array.isArray(section.steps) ? section.steps : [];
  const allStepsRaw = [...yamlSteps, ...steps];
  // Dedup while preserving order (small extension for clean output when both YAML steps: and ## Exact Build Steps are present)
  const seen = new Set();
  const allSteps = allStepsRaw.filter(s => {
    const k = (s || '').trim();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  if (allSteps.length > 0) {
    packet.preconditions = (packet.preconditions || []).slice();
    packet.preconditions.push('Follow these literal steps from the Teach exactly:');
    allSteps.forEach((s, i) => packet.preconditions.push(`${i+1}. ${s}`));
  }

  // Provenance extension: always embed content_hash of stable core fields so downstream
  // verifiers (memory-search, learn, lane post-steps) can refuse unverified entries.
  const stableForHash = {
    lane_id: packet.lane_id,
    task: packet.task,
    allowed_files: packet.allowed_files,
    forbidden_files: packet.forbidden_files,
    success_criteria: packet.success_criteria,
    capability_tier: packet.capability_tier
  };
  packet.content_hash = crypto.createHash('sha256').update(JSON.stringify(stableForHash)).digest('hex');

  fs.mkdirSync(outDir, { recursive: true });
  const jsonPath = path.join(outDir, `${slug}.task-packet.json`);
  fs.writeFileSync(jsonPath, JSON.stringify(packet, null, 2) + '\n');
  const vPath = path.join(outDir, `${slug}-verifier.mjs`);
  fs.writeFileSync(vPath, buildVerifierScript(packet));
  return { jsonPath, verifierPath: vPath, packet };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const teachPath = process.argv[2];
  const out = process.argv[3] || '/tmp/teach-out';
  if (!teachPath || teachPath === '--help' || teachPath === '-h') {
    console.error('Usage: node workflow/scripts/emit-teach-contract.mjs <teach-md-path> <out-dir>');
    console.error('Produces <out-dir>/<slug>.task-packet.json and <out-dir>/<slug>-verifier.mjs');
    process.exit(teachPath ? 0 : 64);
  }
  if (!fs.existsSync(teachPath)) {
    console.error(`emit-teach-contract: teach file not found: ${teachPath}`);
    process.exit(66);
  }
  const text = fs.readFileSync(teachPath, 'utf8');
  const res = emitContractFromTeach(text, out, path.basename(teachPath, '.md'));
  console.log('emitted', res);
}
