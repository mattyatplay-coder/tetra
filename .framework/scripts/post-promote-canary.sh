#!/usr/bin/env bash
# post-promote-canary.sh — watch prod right after a /promote, pinned to the
# VERIFIED AgentOS contracts (HB6). Closes the Pillar-8 blind spot: CI-green
# ≠ prod-works (stale image, missing env, proxy-buffered stream).
#
# Probes (each best-effort; --json for machine output):
#   1. HEALTH  — GET /api/health, retried through a cold-start grace window
#                (Render free-tier ~50s first byte). status ok|degraded = up;
#                no 200 within grace = DOWN (fail).
#   2. VERSION — GET /api/version → `commit` (RENDER_GIT_COMMIT). With
#                --expect-commit, a mismatch is the STALE-IMAGE burn → fail.
#   3. SSE     — GET /api/video-editor/<id>/events: the ONLY heartbeat stream
#                with `X-Accel-Buffering: no` + a 15s keepalive. Asserts those
#                response headers so a proxy-buffered stream is caught. (The
#                storyEditor/llm/genreTesting SSE routes lack them and false-fail,
#                so we do NOT probe those.)
#
# Why these exact routes: verified against AgentOS-development/backend/src
# (videoEditorController.ts SSE_HEARTBEAT_MS=15000 + X-Accel-Buffering;
# index.ts /api/version exposes commit; /api/health/detailed has NO version field
# — /api/version is the real version seam).
#
# Usage:
#   post-promote-canary.sh --url https://api.example.com \
#       [--expect-commit <sha>] [--sse-id <jobId>] [--grace 60] [--json]
#
# Exit: 0 = all probes pass, 1 = at least one fail. (WARN alone does not fail.)
set -uo pipefail

URL=""; EXPECT_COMMIT=""; SSE_ID=""; GRACE=60; FORMAT="text"; POLL=3
while [ $# -gt 0 ]; do
  case "$1" in
    --url) URL="${2%/}"; shift 2 ;;
    --expect-commit) EXPECT_COMMIT="$2"; shift 2 ;;
    --sse-id) SSE_ID="$2"; shift 2 ;;
    --grace) GRACE="$2"; shift 2 ;;
    --poll) POLL="$2"; shift 2 ;;            # poll interval (test override)
    --json) FORMAT="json"; shift ;;
    -h|--help) sed -n '2,30p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "post-promote-canary: unknown arg $1" >&2; exit 64 ;;
  esac
done
[ -z "$URL" ] && { echo "post-promote-canary: --url required" >&2; exit 64; }
command -v curl >/dev/null 2>&1 || { echo "post-promote-canary: curl not found" >&2; exit 127; }

FAILS=0; WARNS=0
declare -a RESULTS
record() { RESULTS+=("$1|$2|$3"); case "$1" in FAIL) FAILS=$((FAILS+1));; WARN) WARNS=$((WARN+1));; esac; }

now() { date +%s; }

# --- 1. HEALTH with cold-start grace -----------------------------------------
HEALTH_OK=0; DEADLINE=$(( $(now) + GRACE )); LAST_CODE=""
while :; do
  LAST_CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$URL/api/health" 2>/dev/null || echo "000")
  if [ "$LAST_CODE" = "200" ]; then HEALTH_OK=1; break; fi
  [ "$(now)" -ge "$DEADLINE" ] && break
  sleep "$POLL"
done
if [ "$HEALTH_OK" = "1" ]; then
  BODY=$(curl -s --max-time 10 "$URL/api/health" 2>/dev/null || echo "")
  STATUS=$(printf '%s' "$BODY" | grep -oE '"status"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed -E 's/.*"([^"]*)"$/\1/')
  case "$STATUS" in
    ok)       record PASS health "200 status=ok" ;;
    degraded) record WARN health "200 status=degraded (up but unhealthy)" ;;
    *)        record PASS health "200 status=${STATUS:-unknown}" ;;
  esac
else
  record FAIL health "no 200 within ${GRACE}s grace (last code ${LAST_CODE}) — prod DOWN or never started"
fi

# --- 2. VERSION (stale-image catch) ------------------------------------------
if [ "$HEALTH_OK" = "1" ]; then
  VBODY=$(curl -s --max-time 10 "$URL/api/version" 2>/dev/null || echo "")
  COMMIT=$(printf '%s' "$VBODY" | grep -oE '"commit"[[:space:]]*:[[:space:]]*"[^"]*"' | head -1 | sed -E 's/.*"([^"]*)"$/\1/')
  if [ -z "$COMMIT" ]; then
    record WARN version "no /api/version commit field in response"
  elif [ -n "$EXPECT_COMMIT" ]; then
    # match if either is a prefix of the other (short vs full SHA)
    case "$COMMIT" in "$EXPECT_COMMIT"*) M=1 ;; *) case "$EXPECT_COMMIT" in "$COMMIT"*) M=1 ;; *) M=0 ;; esac ;; esac
    if [ "$M" = "1" ]; then record PASS version "commit=$COMMIT matches promoted build"
    else record FAIL version "commit=$COMMIT != expected $EXPECT_COMMIT — STALE IMAGE (deploy did not take)"; fi
  else
    record WARN version "commit=$COMMIT (no --expect-commit to assert against)"
  fi
fi

# --- 3. SSE heartbeat stream (not proxy-buffered) ----------------------------
if [ "$HEALTH_OK" = "1" ] && [ -n "$SSE_ID" ]; then
  HDRS=$(curl -s -D - -o /dev/null --max-time 6 "$URL/api/video-editor/$SSE_ID/events" 2>/dev/null || true)
  CT=$(printf '%s' "$HDRS" | grep -iE '^content-type:' | head -1)
  XAB=$(printf '%s' "$HDRS" | grep -iE '^x-accel-buffering:' | head -1)
  if printf '%s' "$CT" | grep -qi 'text/event-stream'; then
    if printf '%s' "$XAB" | grep -qi 'no'; then
      record PASS sse "text/event-stream + X-Accel-Buffering:no (stream not buffered)"
    else
      record FAIL sse "event-stream but missing 'X-Accel-Buffering: no' — Render proxy will buffer this stream"
    fi
  else
    record FAIL sse "GET /api/video-editor/$SSE_ID/events not an event-stream (got: ${CT:-no content-type})"
  fi
elif [ "$HEALTH_OK" = "1" ]; then
  record WARN sse "skipped — pass --sse-id <jobId> to probe the heartbeat stream"
fi

# --- report ------------------------------------------------------------------
VERDICT="PASS"; [ "$FAILS" -gt 0 ] && VERDICT="FAIL"
if [ "$FORMAT" = "json" ]; then
  printf '{"url":"%s","verdict":"%s","fails":%s,"warns":%s,"probes":[' "$URL" "$VERDICT" "$FAILS" "$WARNS"
  first=1
  for r in "${RESULTS[@]}"; do
    IFS='|' read -r st probe msg <<< "$r"
    msg_esc=$(printf '%s' "$msg" | sed 's/\\/\\\\/g;s/"/\\"/g')
    [ $first -eq 0 ] && printf ','; first=0
    printf '{"status":"%s","probe":"%s","detail":"%s"}' "$st" "$probe" "$msg_esc"
  done
  printf ']}\n'
else
  echo "post-promote-canary: $URL → $VERDICT ($FAILS fail, $WARNS warn)"
  for r in "${RESULTS[@]}"; do IFS='|' read -r st probe msg <<< "$r"; printf '  %-4s %-8s %s\n' "$st" "$probe" "$msg"; done
fi
[ "$FAILS" -eq 0 ]
