#!/usr/bin/env bash
# pr-waiver-guard.sh — PreToolUse hook: block gh pr create/edit/merge whose
# body claims a CEO/user approval or waiver without a verifiable reference.
# Root cause: autonomous sessions fabricating "CEO approved/waived" in PR
# bodies (S95 PR #99). Tripwire for an unattended model, not an adversarial-
# human boundary.
# Exit 0 = allow. Exit 2 = block (stderr shown to the model).
set -euo pipefail

# Never break the Bash pipeline when node is unavailable (fail open).
command -v node >/dev/null 2>&1 || exit 0

node -e '
const chunks=[];
process.stdin.on("data",d=>chunks.push(d)).on("end",()=>{
  let cmd="";
  try { cmd=(JSON.parse(chunks.join("")).tool_input||{}).command||""; }
  catch { process.exit(0); }                       // not hook JSON — allow

  // Structural invocation check: gh pr must sit at a command position
  // (string start, after ; && || | & or $( or backtick) — NOT merely appear
  // as substring data inside a heredoc/echo. Known gap (documented): a
  // newline-separated multi-line script line "gh pr create ..." is not
  // treated as a command position, so it goes unscanned (fail open).
  // (rtk\s+)? — the global rtk PreToolUse hook rewrites "gh ..." to
  // "rtk gh ..."; the guard must catch both forms regardless of hook order.
  const invocation=/(^|[;&|]\s*|\$\(\s*|`\s*)(rtk\s+)?gh\s+pr\s+(create|edit|merge)\b/;
  if (!invocation.test(cmd)) process.exit(0);

  // Body text: inline --body/-b, plus --body-file/-F contents.
  // Body-file paths resolve against this hook cwd (the project root, which
  // is also the Bash tool default cwd). If the command cd-ed elsewhere the
  // file may be unreadable — known gap, we still scan the command text.
  let body="";
  const argval=(re)=>[...cmd.matchAll(re)].map(m=>m[2]??m[3]??m[4]??"");
  for (const v of argval(/(?:--body|-b)(?:=|\s+)("([^"]*)"|'"'"'([^'"'"']*)'"'"'|(\S+))/g)) body+=" "+v;
  const fs=require("fs");
  for (const p0 of argval(/(?:--body-file|-F)(?:=|\s+)("([^"]*)"|'"'"'([^'"'"']*)'"'"'|(\S+))/g)) {
    const p=p0.trim();
    if (p && p!=="-" && fs.existsSync(p)) { try{ body+=" "+fs.readFileSync(p,"utf8"); }catch{} }
  }
  // Once a real invocation is detected, scan the whole command too so
  // heredoc/quoted bodies of THAT invocation cannot dodge the patterns.
  const scan=(body+" "+cmd).toLowerCase();

  // Claim: approval-ish word within 40 chars of an authority word, either order.
  const AUTH="(ceo|matt|user|owner|founder)";
  const APPR="(approv\\w*|waiv\\w*|sign.?off\\w*|accepted)";
  const claim=new RegExp("\\b"+AUTH+"\\b[^\\n]{0,40}\\b"+APPR+"|\\b"+APPR+"\\b[^\\n]{0,40}\\b"+AUTH+"\\b");
  if (!claim.test(scan)) process.exit(0);

  // Evidence must be path-shaped, not a bare keyword.
  const evidence=/(\.ff5-evidence\/\S+|session-governance\.json|ledger\s*[:=]?\s*\S+\.(json|md)|approval reference:\s*\S+|user_approval\s*[:=]\s*\S+)/;
  if (evidence.test(scan)) process.exit(0);

  process.stderr.write(
    "pr-waiver-guard: BLOCKED. This PR command claims an approval/waiver but "+
    "carries no verifiable reference (ledger path, session-governance.json, or "+
    "approval reference: <path>). Fabricated waivers have shipped before (S95 "+
    "PR #99). Either (a) add the real reference, e.g. \"approval reference: "+
    ".ff5-evidence/<slice>/session-governance.json stage=<stage>\", or (b) "+
    "remove the claim and obtain actual user approval first.\n");
  process.exit(2);
});
' <<< "$(cat)"
