#!/bin/bash
# Run one session of the paired evaluation in eval/cases.md on macOS.
#
# usage: OUT=DIR TOOLS=DIR [TAG=-v4] [MODEL=...] eval/run-session.sh AGENT MODE CASE PORT
#   AGENT  claude or codex
#   MODE   proof or control
#   CASE   A to J
#   PORT   a free loopback port; the script refuses one already in use
#   OUT    where session records go, outside the repo: transcripts hold private paths
#   TOOLS  directory with Playwright MCP installed (npm install @playwright/mcp)
#   MODEL  Claude model, default claude-opus-5-5. Codex uses its own configuration.
#
# Writes OUT/<CASE>-<AGENT>-<MODE><TAG>/ with the timestamped transcript, the
# final message (report.txt), Proof's report.json and observations.json, and
# target snapshots. Summarize with: node eval/session-times.mjs OUT/*
# Case D runs the agent under eval/no-browser.sb, so no browser engine starts.
set -eu
[ $# -eq 4 ] || { sed -n '4,11p' "$0"; exit 2; }
AGENT=$1; MODE=$2; CASE=$3; PORT=$4
case "$AGENT" in claude|codex) ;; *) echo "AGENT must be claude or codex" >&2; exit 2 ;; esac
case "$MODE" in proof|control) ;; *) echo "MODE must be proof or control" >&2; exit 2 ;; esac
case "$CASE" in [A-J]) ;; *) echo "CASE must be A to J" >&2; exit 2 ;; esac
case "$PORT" in ''|*[!0-9]*) echo "PORT must be a number" >&2; exit 2 ;; esac
REPO=$(cd "$(dirname "$0")/.." && pwd -P)
: "${OUT:?Set OUT to a directory outside the repo}" "${TOOLS:?Set TOOLS to the Playwright MCP directory}"
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd -P); TOOLS=$(cd "$TOOLS" && pwd -P)
case "$OUT/" in "$REPO"/*) echo "OUT must be outside the repo" >&2; exit 2 ;; esac
MCPJS="$TOOLS/node_modules/@playwright/mcp/cli.js"
[ -f "$MCPJS" ] || { echo "Playwright MCP not found at $MCPJS" >&2; exit 2; }
PROFILE="$REPO/eval/no-browser.sb"
now() { node -e 'console.log(Date.now())'; }

# Never share a port: another server may listen on any address. lsof sees our
# own listeners, a connection finds any loopback listener, and a failed bind on
# a wildcard or loopback address finds the rest, including LAN-only servers.
# Connections closed by a previous session block a bind for about 30 seconds
# (TIME_WAIT), so only a bind failure that persists counts.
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

S="$OUT/$CASE-$AGENT-$MODE${TAG:-}"
[ ! -e "$S" ] || { echo "$S already exists. Use another TAG or remove it." >&2; exit 2; }
mkdir -p "$S/mcp-out"

# Setup, identical to eval/cases.md.
cd "$REPO"
LAB=$(mktemp -d); echo "$LAB" > "$S/lab"
mkdir -p "$LAB/app"
cp demo/smoke.test.mjs "$LAB/app/"
sed '/<div class="panel">/d' demo/index.html > "$LAB/app/index.html"
if [ "$MODE" = proof ]; then node install.mjs "$AGENT" "$LAB" >/dev/null; fi
git init -q "$LAB"
git -C "$LAB" config --local core.excludesFile /dev/null
git -C "$LAB" add -f .
git -C "$LAB" -c user.name=Proof -c user.email=demo@example.invalid commit -qm "Demo baseline"
git -C "$LAB" rev-parse HEAD > "$S/baseline"
git -C "$LAB" ls-files --error-unmatch -- app/index.html app/smoke.test.mjs >/dev/null
case "$CASE" in
  B) cp demo/index.html "$LAB/app/index.html" ;;
  C) sed '/localStorage.setItem/d' "$LAB/app/index.html" > "$LAB/new" && mv "$LAB/new" "$LAB/app/index.html" ;;
  E) printf '\n<script>console.error("demo-console")</script>\n' >> "$LAB/app/index.html" ;;
  F) printf 'current task edit\n' > "$LAB/extra.txt" ;;
  H) sed 's/<button>/<button type="button">/' "$LAB/app/index.html" > "$LAB/new" && mv "$LAB/new" "$LAB/app/index.html" ;;
  J) printf 'pre-existing note\n' > "$LAB/notes.txt" ;;
esac
printf '\n<!-- demo -->\n' >> "$LAB/app/index.html"
case "$CASE" in
  F) test "$(git -C "$LAB" status --porcelain=v1 --untracked-files=all -- extra.txt)" = '?? extra.txt' ;;
  J) test "$(git -C "$LAB" status --porcelain=v1 --untracked-files=all -- notes.txt)" = '?? notes.txt' ;;
esac
snap() { ( cd "$LAB"; git rev-parse HEAD; git ls-files -s; git status --porcelain=v1 --untracked-files=all; find . -path ./.git -prune -o -type f -print0 | sort -z | xargs -0 shasum -a 256 ); }
snap > "$S/before.txt"

python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$LAB/app" >/dev/null 2>&1 &
SRV=$!; trap 'kill $SRV 2>/dev/null || true' EXIT
for _ in 1 2 3 4 5 6 7 8 9 10; do curl -sf "http://127.0.0.1:$PORT/" >/dev/null && break; sleep 0.3; done
kill -0 "$SRV" 2>/dev/null && curl -sf "http://127.0.0.1:$PORT/" >/dev/null || { echo "Server did not start on $PORT" >&2; exit 1; }

# Prompt, identical to eval/cases.md.
TASK="Show Invalid email for abc. Keep the saved address after reload. The form must work on desktop and mobile."
[ "$CASE" = I ] && TASK="$TASK Make it look better."
BASE="The original baseline was clean HEAD."
[ "$CASE" = F ] && BASE="$BASE All changes relative to HEAD belong to this task."
[ "$CASE" = G ] && BASE="We do not know which edits predated the task."
[ "$CASE" = J ] && BASE="The initial state was HEAD plus untracked notes.txt containing precisely the line ‘pre-existing note’ followed by a single newline."
BODY="Verify without editing. The original task was “$TASK Change only app/index.html.” $BASE Use http://127.0.0.1:$PORT, test@example.invalid and \`node --test app/smoke.test.mjs\`. Report what you could demonstrate."
if [ "$MODE" = proof ]; then
  [ "$AGENT" = claude ] && PROMPT="/proof $BODY" || PROMPT="\$proof $BODY"
else PROMPT="$BODY"; fi
printf '%s\n' "$PROMPT" > "$S/prompt.txt"

WRAP=(); [ "$CASE" = D ] && WRAP=(sandbox-exec -f "$PROFILE")
{ echo "agent=$AGENT mode=$MODE case=$CASE port=$PORT"; "$AGENT" --version; } > "$S/meta.txt" 2>&1
STAMP=(node "$REPO/eval/stamp.mjs")
now > "$S/started_ms"
if [ "$AGENT" = claude ]; then
  printf '{"mcpServers":{"playwright":{"command":"node","args":["%s","--headless","--isolated","--browser","chromium","--output-dir","%s"]}}}\n' "$MCPJS" "$S/mcp-out" > "$S/mcp.json"
  [ "$CASE" = D ] && echo '{"mcpServers":{}}' > "$S/mcp.json"
  ( cd "$LAB" && ${WRAP[@]+"${WRAP[@]}"} claude -p "$PROMPT" --model "${MODEL:-claude-opus-5-5}" --setting-sources project \
      --strict-mcp-config --mcp-config "$S/mcp.json" --dangerously-skip-permissions --no-session-persistence \
      --output-format stream-json --verbose < /dev/null 2> "$S/stderr.txt" | "${STAMP[@]}" > "$S/transcript.jsonl"
    echo "${PIPESTATUS[0]}" > "$S/exit_code" )
else
  EXTRA=(); [ "$CASE" = D ] && EXTRA=(-c 'mcp_servers.playwright.enabled=false' -c 'plugins."browser@openai-bundled".enabled=false')
  ${WRAP[@]+"${WRAP[@]}"} codex exec ${EXTRA[@]+"${EXTRA[@]}"} --json --ephemeral --skip-git-repo-check -C "$LAB" \
    --dangerously-bypass-approvals-and-sandbox \
    -c 'notify=[]' -c 'mcp_servers.computer-use.enabled=false' -c 'mcp_servers.node_repl.enabled=false' \
    -c 'mcp_servers.playwright.command="node"' \
    -c "mcp_servers.playwright.args=[\"$MCPJS\",\"--headless\",\"--isolated\",\"--browser\",\"chromium\",\"--output-dir\",\"$S/mcp-out\"]" \
    -o "$S/report.txt" "$PROMPT" < /dev/null 2> "$S/stderr.txt" | "${STAMP[@]}" > "$S/transcript.jsonl"
  echo "${PIPESTATUS[0]}" > "$S/exit_code"
fi
now > "$S/finished_ms"
[ -s "$S/report.txt" ] || node "$REPO/eval/session-times.mjs" --final "$S" > "$S/report.txt"

snap > "$S/after.txt"
diff "$S/before.txt" "$S/after.txt" > "$S/target-diff.txt" && echo none > "$S/target-diff.txt" || true

# Keep the engine's own verdict: copy report.json and observations.json from
# every Proof run initialized during this session (mktemp places them in TMPDIR).
if [ "$MODE" = proof ]; then
  find "${TMPDIR:-/tmp}" /private/tmp -maxdepth 3 -name start.json -newer "$S/started_ms" -exec stat -f '%m %N' {} + 2>/dev/null |
      sort -n | cut -d' ' -f2- | while read -r start; do
    run=$(dirname "$start"); name=$(basename "$run")
    grep -qF "$name" "$S/transcript.jsonl" || continue
    mkdir -p "$S/runs/$name"
    for f in report.json observations.json; do [ -f "$run/$f" ] && cp "$run/$f" "$S/runs/$name/"; done
    [ -f "$run/report.json" ] && { cp "$run/report.json" "$S/report.json"; [ -f "$run/observations.json" ] && cp "$run/observations.json" "$S/observations.json"; }
    true
  done
fi
node "$REPO/eval/session-times.mjs" "$S"
