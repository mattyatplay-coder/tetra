#!/usr/bin/env node
// Detached launcher for a managed worktree backend dev server.
// Usage: node workflow/scripts/spawn-worktree-backend.js <worktree-backend-dir> [logfile]
// Spawns `node --max-old-space-size=4096 dist/index.js` detached from that dir
// (PORT comes from the worktree's backend/.env) and prints the PID.
const fs = require('fs');
const { spawn } = require('child_process');

const cwd = process.argv[2];
const log = process.argv[3] || '/tmp/worktree-backend.log';
if (!cwd || !fs.existsSync(cwd + '/dist/index.js')) {
  console.error('usage: spawn-worktree-backend.js <backend-dir-with-dist> [logfile]');
  process.exit(1);
}
const out = fs.openSync(log, 'a');
const p = spawn('node', ['--max-old-space-size=4096', 'dist/index.js'], {
  cwd,
  detached: true,
  stdio: ['ignore', out, out],
});
console.log('PID=' + p.pid + ' log=' + log);
p.unref();
