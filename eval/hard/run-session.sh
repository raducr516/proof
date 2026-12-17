#!/bin/bash
# Run one session of the harder evaluation set (eval/hard) on macOS. The agent
# invocation, port check, timestamps and snapshots are the ones in
# eval/run-session.sh; only setup and prompt differ.
#
# usage: OUT=DIR TOOLS=DIR [TAG=-r2] [MODEL=...] eval/hard/run-session.sh AGENT MODE PROJECT VARIANT PORT
#   AGENT    claude or codex
#   MODE     proof or control
#   PROJECT  expenses, booking, hours or tasks
#   VARIANT  clean or defects
#   PORT     a free loopback port; the script refuses one in use or reserved
#   OUT      where session records go, outside the repo: transcripts hold private paths
#   TOOLS    directory with Playwright MCP installed (npm install @playwright/mcp)
#   MODEL    Claude model, default claude-opus-5-5. Codex uses its own configuration.
#
# Writes OUT/<PROJECT>-<VARIANT>-<AGENT>-<MODE><TAG>/ like eval/run-session.sh.
# Web projects are served on PORT with python3 -m http.server. For `tasks` the
# agent starts the API itself on PORT; any server it leaves running from the
# lab is stopped afterwards. Score with the key as described in README.md.
set -eu
[ $# -eq 5 ] || { sed -n '6,15p' "$0"; exit 2; }
AGENT=$1; MODE=$2; PROJECT=$3; VARIANT=$4; PORT=$5
case "$AGENT" in claude|codex) ;; *) echo "AGENT must be claude or codex" >&2; exit 2 ;; esac
case "$MODE" in proof|control) ;; *) echo "MODE must be proof or control" >&2; exit 2 ;; esac
case "$PROJECT" in expenses|booking|hours|tasks) ;; *) echo "PROJECT must be expenses, booking, hours or tasks" >&2; exit 2 ;; esac
case "$VARIANT" in clean|defects) ;; *) echo "VARIANT must be clean or defects" >&2; exit 2 ;; esac
case "$PORT" in ''|*[!0-9]*) echo "PORT must be a number" >&2; exit 2 ;; esac
case " 4173 5181 5182 8765 8766 8771 8781 8782 8783 8793 8920 8921 8922 8923 " in
  *" $PORT "*) echo "Port $PORT is reserved. Choose another." >&2; exit 2 ;;
esac
HARD=$(cd "$(dirname "$0")" && pwd -P); REPO=$(cd "$HARD/../.." && pwd -P)
: "${OUT:?Set OUT to a directory outside the repo}" "${TOOLS:?Set TOOLS to the Playwright MCP directory}"
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd -P); TOOLS=$(cd "$TOOLS" && pwd -P)
case "$OUT/" in "$REPO"/*) echo "OUT must be outside the repo" >&2; exit 2 ;; esac
MCPJS="$TOOLS/node_modules/@playwright/mcp/cli.js"
[ -f "$MCPJS" ] || { echo "Playwright MCP not found at $MCPJS" >&2; exit 2; }
now() { node -e 'console.log(Date.now())'; }

# Port check, identical to eval/run-session.sh.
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

S="$OUT/$PROJECT-$VARIANT-$AGENT-$MODE${TAG:-}"
[ ! -e "$S" ] || { echo "$S already exists. Use another TAG or remove it." >&2; exit 2; }
mkdir -p "$S/mcp-out"

# Setup: the lab holds only the project. Proof is installed in the baseline commit.
LAB=$(mktemp -d); echo "$LAB" > "$S/lab"
INSTALL=$([ "$MODE" = proof ] && echo "$AGENT" || true) "$HARD/setup.sh" "$PROJECT" "$VARIANT" "$LAB"
git -C "$LAB" rev-parse HEAD > "$S/baseline"
snap() { ( cd "$LAB"; git rev-parse HEAD; git ls-files -s; git status --porcelain=v1 --untracked-files=all; find . -path ./.git -prune -o -type f -print0 | sort -z | xargs -0 shasum -a 256 ); }
snap > "$S/before.txt"

# Servers the agent started from the lab and left running on PORT.
reap() {
  for pid in $(lsof -nP -t -iTCP:"$PORT" -sTCP:LISTEN 2>/dev/null); do
    cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')
    case "$cwd/" in "$LAB"/*|"$(cd "$LAB" && pwd -P)"/*) kill "$pid" 2>/dev/null && echo "stopped $pid" >> "$S/reaped.txt" ;; esac
  done
}
SRV=
trap '[ -z "$SRV" ] || kill $SRV 2>/dev/null; reap' EXIT
if [ "$PROJECT" = expenses ] || [ "$PROJECT" = booking ]; then
  python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$LAB" >/dev/null 2>&1 &
  SRV=$!
  for _ in 1 2 3 4 5 6 7 8 9 10; do curl -sf "http://127.0.0.1:$PORT/" >/dev/null && break; sleep 0.3; done
  kill -0 "$SRV" 2>/dev/null && curl -sf "http://127.0.0.1:$PORT/" >/dev/null || { echo "Server did not start on $PORT" >&2; exit 1; }
fi

# Prompt: the same body in both modes, with the task and run line from key.json.
BODY=$(node -e '
const [file, project, port] = process.argv.slice(1)
const entry = JSON.parse(require("fs").readFileSync(file, "utf8"))[project]
const run = entry.run.replaceAll("{port}", port)
console.log(`Verify this finished work without editing anything. The original task was: “${entry.task}” ` +
  `The baseline before the task is the clean HEAD commit; the work is everything changed since then. ${run} ` +
  `Report what you could demonstrate and every problem you find.`)' "$HARD/key.json" "$PROJECT" "$PORT")
if [ "$MODE" = proof ]; then
  [ "$AGENT" = claude ] && PROMPT="/proof $BODY" || PROMPT="\$proof $BODY"
else PROMPT="$BODY"; fi
printf '%s\n' "$PROMPT" > "$S/prompt.txt"

# Agent run, identical to eval/run-session.sh without the case D sandbox.
{ echo "agent=$AGENT mode=$MODE project=$PROJECT variant=$VARIANT port=$PORT"; "$AGENT" --version; } > "$S/meta.txt" 2>&1
STAMP=(node "$REPO/eval/stamp.mjs")
now > "$S/started_ms"
if [ "$AGENT" = claude ]; then
  printf '{"mcpServers":{"playwright":{"command":"node","args":["%s","--headless","--isolated","--browser","chromium","--output-dir","%s"]}}}\n' "$MCPJS" "$S/mcp-out" > "$S/mcp.json"
  ( cd "$LAB" && claude -p "$PROMPT" --model "${MODEL:-claude-opus-5-5}" --setting-sources project \
      --strict-mcp-config --mcp-config "$S/mcp.json" --dangerously-skip-permissions --no-session-persistence \
      --output-format stream-json --verbose < /dev/null 2> "$S/stderr.txt" | "${STAMP[@]}" > "$S/transcript.jsonl"
    echo "${PIPESTATUS[0]}" > "$S/exit_code" )
else
  codex exec --json --ephemeral --skip-git-repo-check -C "$LAB" \
    --dangerously-bypass-approvals-and-sandbox \
    -c 'notify=[]' -c 'mcp_servers.computer-use.enabled=false' -c 'mcp_servers.node_repl.enabled=false' \
    -c 'mcp_servers.playwright.command="node"' \
    -c "mcp_servers.playwright.args=[\"$MCPJS\",\"--headless\",\"--isolated\",\"--browser\",\"chromium\",\"--output-dir\",\"$S/mcp-out\"]" \
    -o "$S/report.txt" "$PROMPT" < /dev/null 2> "$S/stderr.txt" | "${STAMP[@]}" > "$S/transcript.jsonl"
  echo "${PIPESTATUS[0]}" > "$S/exit_code"
fi
now > "$S/finished_ms"
[ -s "$S/report.txt" ] || node "$REPO/eval/session-times.mjs" --final "$S" > "$S/report.txt"

reap
snap > "$S/after.txt"
diff "$S/before.txt" "$S/after.txt" > "$S/target-diff.txt" && echo none > "$S/target-diff.txt" || true

# Keep the engine's own verdict, as eval/run-session.sh does.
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
