#!/usr/bin/env node
/**
 * Provenance / hash verifier (high priority item 5).
 * Checks content_hash (sha256 of core content) against provided data.
 * Usage:
 *   node workflow/scripts/verify-provenance.mjs --file <knowledge-or-packet.json>
 * Refuses (nonzero exit) on missing or mismatched hash.
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';

function sha256(s) {
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex');
}

export function verifyProvenance(entry) {
  // Pure fn for reuse in runners, learn, memory paths for small-model/tin y.
  const declared = entry.content_hash || (entry.provenance && entry.provenance.content_hash);
  if (!declared) return { ok: false, reason: 'NO_HASH: entry has no content_hash. Refusing to trust unverified knowledge.' };
  let toHash;
  if (entry.task || entry.allowed_files) {
    const stable = {
      lane_id: entry.lane_id,
      task: entry.task,
      allowed_files: entry.allowed_files,
      forbidden_files: entry.forbidden_files,
      success_criteria: entry.success_criteria,
      capability_tier: entry.capability_tier
    };
    toHash = JSON.stringify(stable);
  } else {
    const copy = { ...entry };
    delete copy.content_hash;
    delete copy.provenance;
    toHash = JSON.stringify(copy);
  }
  const computed = sha256(toHash);
  if (computed !== declared) {
    return { ok: false, reason: `HASH_MISMATCH: declared=${declared} computed=${computed}. Refusing unverified entry.` };
  }
  return { ok: true };
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--file') o.file = argv[++i];
  }
  return o;
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.file) {
  console.error('usage: verify-provenance --file <json>');
  process.exit(2);
}

const full = path.resolve(opts.file);
if (!fs.existsSync(full)) {
  console.error('file not found', full);
  process.exit(2);
}

const data = JSON.parse(fs.readFileSync(full, 'utf8'));
const res = verifyProvenance(data);
if (!res.ok) {
  console.error(res.reason);
  process.exit(1);
}
console.log('PROVENANCE_OK', full);
process.exit(0);
