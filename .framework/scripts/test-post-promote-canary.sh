#!/usr/bin/env bash
# test-post-promote-canary.sh — fixture test for post-promote-canary.sh.
# Spins a local python3 server emulating the prod contracts and asserts the
# canary: passes a good promote, catches a stale image, catches a down service,
# tolerates a Render-style cold start, and verifies the SSE stream headers.
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
CANARY="$SCRIPT_DIR/post-promote-canary.sh"
PASS=0; FAIL=0
ok()  { echo "  ok  : $1"; PASS=$((PASS+1)); }
bad() { echo "  FAIL: $1"; FAIL=$((FAIL+1)); }
command -v python3 >/dev/null 2>&1 || { echo "SKIP: python3 not available"; exit 0; }

WORK=$(mktemp -d); trap 'rm -rf "$WORK"; [ -n "${SRV_PID:-}" ] && kill "$SRV_PID" 2>/dev/null || true' EXIT

cat > "$WORK/fixture.py" <<'PY'
import sys, http.server, socketserver, threading
MODE, COMMIT, PORTFILE = sys.argv[1], sys.argv[2], sys.argv[3]
state = {"health_hits": 0}
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        p = self.path
        if p == "/api/health":
            state["health_hits"] += 1
            if MODE == "down":
                self.send_response(500); self.end_headers(); self.wfile.write(b'{"status":"critical"}'); return
            if MODE == "coldstart" and state["health_hits"] <= 2:
                self.send_response(503); self.end_headers(); self.wfile.write(b"warming up"); return
            self.send_response(200); self.send_header("Content-Type","application/json"); self.end_headers()
            self.wfile.write(b'{"status":"ok"}'); return
        if p == "/api/version":
            self.send_response(200); self.send_header("Content-Type","application/json"); self.end_headers()
            self.wfile.write(('{"commit":"%s","branch":"main"}' % COMMIT).encode()); return
        if p.startswith("/api/video-editor/") and p.endswith("/events"):
            self.send_response(200)
            self.send_header("Content-Type","text/event-stream")
            self.send_header("X-Accel-Buffering","no")
            self.send_header("Cache-Control","no-cache")
            self.end_headers()
            self.wfile.write(b": keepalive\n\n"); self.wfile.flush(); return
        self.send_response(404); self.end_headers()
srv = socketserver.TCPServer(("127.0.0.1", 0), H)
open(PORTFILE,"w").write(str(srv.server_address[1]))
srv.serve_forever()
PY

start() {  # $1=mode $2=commit  → sets URL, SRV_PID
  local pf="$WORK/port.$RANDOM"
  python3 "$WORK/fixture.py" "$1" "$2" "$pf" & SRV_PID=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do [ -s "$pf" ] && break; sleep 0.2; done
  URL="http://127.0.0.1:$(cat "$pf")"
}
stop() { kill "$SRV_PID" 2>/dev/null || true; wait "$SRV_PID" 2>/dev/null || true; SRV_PID=""; }

# 1. GOOD promote: healthy, commit matches, SSE headers correct → PASS (exit 0)
start healthy abc123def
OUT=$(bash "$CANARY" --url "$URL" --expect-commit abc123def --sse-id job-1 --grace 5 --poll 1 2>&1); RC=$?
stop
[ "$RC" -eq 0 ] && ok "good promote → exit 0" || bad "good promote should pass (rc=$RC)\n$OUT"
echo "$OUT" | grep -q 'PASS version' && ok "version matches → PASS" || bad "version probe should pass\n$OUT"
echo "$OUT" | grep -q 'PASS sse' && ok "SSE event-stream + X-Accel-Buffering:no → PASS" || bad "sse probe should pass\n$OUT"

# 2. STALE IMAGE: server on old commit, we expected a new one → FAIL (exit 1)
start healthy OLDsha000
OUT=$(bash "$CANARY" --url "$URL" --expect-commit NEWsha999 --sse-id job-1 --grace 5 --poll 1 2>&1); RC=$?
stop
[ "$RC" -ne 0 ] && ok "stale image → non-zero exit" || bad "stale image should fail (rc=$RC)"
echo "$OUT" | grep -qi 'STALE IMAGE' && ok "stale image reported with the right reason" || bad "should name STALE IMAGE\n$OUT"

# 3. DOWN: health 500 throughout, short grace → FAIL
start down whatever
OUT=$(bash "$CANARY" --url "$URL" --grace 4 --poll 1 2>&1); RC=$?
stop
[ "$RC" -ne 0 ] && ok "down service → non-zero exit" || bad "down service should fail (rc=$RC)"
echo "$OUT" | grep -qi 'DOWN' && ok "down reported as prod DOWN" || bad "should report DOWN\n$OUT"

# 4. COLD START: 503 for first 2 hits then 200 → grace absorbs it → PASS
start coldstart abc123def
OUT=$(bash "$CANARY" --url "$URL" --expect-commit abc123def --grace 15 --poll 1 2>&1); RC=$?
stop
[ "$RC" -eq 0 ] && ok "cold start absorbed by grace → exit 0" || bad "cold start should eventually pass (rc=$RC)\n$OUT"

echo ""
echo "post-promote-canary test: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ] || exit 1
