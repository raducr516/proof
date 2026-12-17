# Shared by implement.sh and verify.sh. Expects PORT and REPO; sets OUT, TOOLS, MCPJS.
# The port check and the reaping of servers are the ones in eval/hard/run-session.sh.
case "$PORT" in ''|*[!0-9]*) echo "PORT must be a number" >&2; exit 2 ;; esac
case " 4173 5181 5182 8765 8766 8771 8781 8782 8783 8793 8920 8921 8922 8923 " in
  *" $PORT "*) echo "Port $PORT is reserved. Choose another." >&2; exit 2 ;;
esac
: "${OUT:?Set OUT to a directory outside the repo}" "${TOOLS:?Set TOOLS to the Playwright MCP directory}"
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd -P); TOOLS=$(cd "$TOOLS" && pwd -P)
case "$OUT/" in "$REPO"/*) echo "OUT must be outside the repo" >&2; exit 2 ;; esac
MCPJS="$TOOLS/node_modules/@playwright/mcp/cli.js"
[ -f "$MCPJS" ] || { echo "Playwright MCP not found at $MCPJS" >&2; exit 2; }
now() { node -e 'console.log(Date.now())'; }

listening() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1 || ! python3 - "$1" <<'PY'
import socket, sys, time
port = int(sys.argv[1])
def accepts():
    for family, address in ((socket.AF_INET, '127.0.0.1'), (socket.AF_INET6, '::1')):
        with socket.socket(family) as s:
            s.settimeout(1)
            if s.connect_ex((address, port)) == 0: return True
def binds():
    for family, address in ((socket.AF_INET, '0.0.0.0'), (socket.AF_INET, '127.0.0.1'), (socket.AF_INET6, '::'), (socket.AF_INET6, '::1')):
        with socket.socket(family) as s:
            try: s.bind((address, port))
            except OSError: return False
    return True
for attempt in range(13):
    if accepts(): sys.exit(1)
    if binds(): sys.exit(0)
    time.sleep(5)
sys.exit(1)
PY
}
if listening "$PORT"; then echo "Port $PORT is in use on some address. Choose another." >&2; exit 2; fi

# Servers started from the lab and left running on PORT. Needs LAB and S.
reap() {
  for pid in $(lsof -nP -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null); do
    cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')
    case "$cwd/" in "$LAB"/*) kill "$pid" 2>/dev/null && echo "stopped $pid" >> "$S/reaped.txt" ;; esac
  done
}

mcp_config() {
  printf '{"mcpServers":{"playwright":{"command":"node","args":["%s","--headless","--isolated","--browser","chromium","--output-dir","%s"]}}}\n' \
    "$MCPJS" "$1/mcp-out" > "$1/mcp.json"
}
