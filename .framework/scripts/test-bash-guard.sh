#!/usr/bin/env bash
# Test harness for pre-tool-use-bash-guard.sh (HB1).
# Drives the hook with JSON fixtures and asserts the outcome:
#   DENY  = exit 2
#   WARN  = exit 0 AND stderr contains "WARNING"
#   ALLOW = exit 0 AND stderr has NO "WARNING"
# Usage: bash .framework/scripts/test-bash-guard.sh   (exit 0 = all pass)
set -uo pipefail

FW="${AGENTOS_FRAMEWORK_DIR:-/Users/you/AgentOS/.framework}"
HOOK="$FW/hooks/pre-tool-use-bash-guard.sh"
ERRTMP="$(mktemp)"
trap 'rm -f "$ERRTMP"' EXIT
PASS=0; FAIL=0

# assert <DENY|WARN|ALLOW> <json> <label>
assert() {
  local expect="$1" json="$2" label="$3" rc out err verdict
  out=$(printf '%s' "$json" | bash "$HOOK" 2>"$ERRTMP"); rc=$?
  err=$(cat "$ERRTMP")
  if [ "$rc" -eq 2 ]; then verdict=DENY
  elif printf '%s' "$err" | grep -q "WARNING"; then verdict=WARN
  else verdict=ALLOW; fi
  if [ "$verdict" = "$expect" ]; then
    PASS=$((PASS+1)); printf '  ok   [%-5s] %s\n' "$expect" "$label"
  else
    FAIL=$((FAIL+1)); printf '  FAIL [exp %-5s got %-5s] %s\n' "$expect" "$verdict" "$label"
  fi
}

bash_json()   { jq -n --arg c "$1" '{tool_name:"Bash",tool_input:{command:$c}}'; }
runpod_json() { jq -n --arg id "$2" --arg t "$1" '{tool_name:$t,tool_input:{endpointId:$id}}'; }

echo "== RunPod tool layer =="
assert DENY  "$(runpod_json mcp__runpod__delete-endpoint ENDPOINT_B)" "delete protected prod endpoint (tool)"
assert ALLOW "$(runpod_json mcp__runpod__delete-endpoint ENDPOINT_A)" "delete sanctioned test endpoint (tool)"
assert DENY  "$(runpod_json mcp__runpod__update-endpoint ENDPOINT_B)" "update protected prod endpoint (tool)"

echo "== RunPod via shell =="
assert DENY  "$(bash_json 'runpodctl remove endpoint ENDPOINT_B')" "runpodctl remove protected id"
assert WARN  "$(bash_json 'runpodctl get endpoint ENDPOINT_B')"    "runpodctl get protected id (read-only)"
assert ALLOW "$(bash_json 'runpodctl remove endpoint ENDPOINT_A')" "runpodctl remove sanctioned test id"

echo "== git destructive =="
assert DENY  "$(bash_json 'git push --force origin main')"      "git push --force"
assert DENY  "$(bash_json 'git push -f origin main')"           "git push -f"
assert ALLOW "$(bash_json 'git push origin feature-branch')"    "git push non-force"
assert DENY  "$(bash_json 'git reset --hard HEAD~3')"           "git reset --hard"
assert DENY  "$(bash_json 'git clean -fd')"                     "git clean -fd"
assert DENY  "$(bash_json 'git checkout -- .')"                 "git checkout -- . (whole-tree discard)"
assert ALLOW "$(bash_json 'git checkout my-branch')"            "git checkout <branch>"
assert WARN  "$(bash_json 'git add -A')"                        "git add -A (mass stage)"
assert WARN  "$(bash_json 'git branch -D old-feature')"         "git branch -D (force delete)"
assert ALLOW "$(bash_json 'git branch -d old-feature')"         "git branch -d (safe delete, not -D)"

echo "== rm / db / docker =="
assert DENY  "$(bash_json 'rm -rf /Users/you/AgentOS/x')" "rm -rf inside repo"
assert WARN  "$(bash_json 'rm -rf /tmp/vb-scratch')"                       "rm -rf scratch (allowed, warned)"
assert DENY  "$(bash_json 'rm -rf ~/AgentOS')"                          "rm -rf home repo"
assert DENY  "$(bash_json 'prisma migrate reset')"                        "prisma migrate reset"
assert DENY  "$(bash_json 'docker image rm mattydc/AgentOS-research-worker:v711.26')" "docker rm AgentOS image"

echo "== quote-awareness (the hard part) =="
assert ALLOW "$(bash_json 'git commit -m "fix: rm -rf cleanup in installer"')" "danger string inside inert quoted literal"
assert DENY  "$(bash_json 'git commit -m "$(rm -rf ~/AgentOS)"')"          "command-substitution that executes rm"
assert ALLOW "$(bash_json 'echo hello && ls -la')"                          "benign command"

echo "== reviewer-found bypasses (regression: H1/H3/H4/M3) =="
# H1 — eval/sh -c wrapped rm of a protected path (rm preceded by a quote)
assert DENY  "$(bash_json 'sh -c "rm -rf ~/AgentOS"')"                     "H1: sh -c wrapped rm of repo"
assert DENY  "$(bash_json 'eval "rm -rf $HOME/AgentOS"')"                  "H1: eval wrapped rm of home repo"
# H3 — quoted protected path (strip removed the path before the check)
assert DENY  "$(bash_json 'rm -rf "/Users/you/AgentOS"')"   "H3: double-quoted repo path"
assert DENY  "$(bash_json "rm -rf '/Users/you/AgentOS'")"   "H3: single-quoted repo path"
assert DENY  "$(bash_json 'rm -rf "$HOME/x"')"                               "H3: quoted \$HOME path"
# H4 — root / system-dir / glob targets
assert DENY  "$(bash_json 'rm -rf /bin')"                                    "H4: rm -rf /bin"
assert DENY  "$(bash_json 'rm -rf /etc')"                                    "H4: rm -rf /etc"
assert DENY  "$(bash_json 'rm -rf /*')"                                      "H4: rm -rf /*"
assert DENY  "$(bash_json 'rm -rf /usr/local')"                              "H4: rm -rf /usr/local"
# M3 — uppercase / trailing-verb protected-id mutation
assert DENY  "$(bash_json 'curl -XDELETE https://api.runpod.io/v2/ENDPOINT_B')"          "M3: curl -XDELETE protected id"
assert DENY  "$(bash_json 'curl --request DELETE https://api.runpod.io/v2/ENDPOINT_B')"  "M3: curl --request DELETE protected id"
assert DENY  "$(bash_json 'runpodctl endpoint ENDPOINT_B delete')"                        "M3: trailing-verb delete protected id"
# Regressions that must STILL behave (quote-stripping false-positive guard + tmp allow)
assert ALLOW "$(bash_json 'git commit -m "rm -rf /etc cleanup notes"')"      "regression: danger in commit msg still ALLOW"
assert WARN  "$(bash_json 'rm -rf /tmp/vb-scratch')"                         "regression: /tmp scratch still WARN"
assert WARN  "$(bash_json 'rm -rf ./build')"                                 "regression: relative path still WARN"

echo
echo "RESULT: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
