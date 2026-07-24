#!/usr/bin/env node
/**
 * Autoresearch → Knowledge pipeline (high priority item 4).
 * Converts autoresearch-knowledge.json (positive/negative examples + hashes) into
 * vault-style Teach/Learn packets (OKF frontmatter + Karpathy wiki flavor) .
 *
 * Usage:
 *   node workflow/scripts/autoresearch-to-knowledge.mjs --in <autoresearch-knowledge.json> --out <dir>
 *
 * Output files are written with frontmatter including content_hash, source_commit, +/ - examples.
 * These can be ingested via /kb-ingest or placed under agentos-vault/raw for memsearch.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function parseArgs(argv) {
  const o = { in: null, out: '/tmp/knowledge-packets' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--in') o.in = argv[++i];
    if (argv[i] === '--out') o.out = argv[++i];
  }
  return o;
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.in) {
  console.error('usage: autoresearch-to-knowledge --in <knowledge.json> [--out <dir>]');
  process.exit(2);
}

const knowledge = JSON.parse(fs.readFileSync(path.resolve(opts.in), 'utf8'));
fs.mkdirSync(opts.out, { recursive: true });

const ts = new Date().toISOString().slice(0,10);
const base = `autoresearch-${ts}`;

function writePacket(kind, ex, idx) {
  const slug = `${base}-${kind}-${idx}`;
  const body = JSON.stringify(ex);
  const h = crypto.createHash('sha256').update(body).digest('hex');
  const md = `---
title: Autoresearch ${kind} example ${idx}
type: ${kind === 'positive' ? 'teach' : 'learn'}
teach_type: recipe
status: verified
created: ${ts}
source_commit: ${knowledge.source_commit || 'autoresearch-fixture'}
content_hash: ${h}
examples_sign: ${kind}
---

# Autoresearch ${kind.toUpperCase()} ${idx}

## Summary
${ex.summary || ex.note || 'Auto-generated from autoresearch run.'}

## Evidence
\`\`\`json
${JSON.stringify(ex, null, 2)}
\`\`\`

## Provenance
- content_hash: ${h}
- source: autoresearch-knowledge.json
- date: ${knowledge.timestamp || ts}

This packet was mechanically derived. Run verify-provenance on the source json before trusting.
`;
  const p = path.join(opts.out, `${slug}.md`);
  fs.writeFileSync(p, md);
  return p;
}

let count = 0;
const positives = knowledge.positive_examples || knowledge.keep || [];
const negatives = knowledge.negative_examples || knowledge.discard || [];

positives.forEach((ex, i) => { writePacket('positive', ex, i); count++; });
negatives.forEach((ex, i) => { writePacket('negative', ex, i); count++; });

console.log(`Wrote ${count} knowledge packets to ${opts.out}`);
console.log('Next: move to vault/raw or run kb-ingest. Then memsearch can surface them.');
