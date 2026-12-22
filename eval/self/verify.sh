#!/bin/bash
# Self-check evaluation, step 2: restore the lab of an implementation record at
# the same path and resume that session in a fork, so both arms start from the
# same context and the original session stays as it was. The prompt is the
# same in both arms apart from the `/proof ` prefix. Proof is installed only in
# the proof arm, after restoring, and hidden from Git with .git/info/exclude.
#
# usage: TOOLS=DIR [TAG=-2] eval/self/verify.sh RECORD MODE PORT
#   RECORD  a directory written by implement.sh
#   MODE    proof or control
#   PORT    a free loopback port; for tasks the prompt says the server may use it
#   TOOLS   directory with Playwright MCP installed
#
# Writes RECORD/<MODE><TAG>/ like eval/hard/run-session.sh: prompt.txt,
# transcript.jsonl, report.txt, before.txt, after.txt, target-diff.txt, timings,
# and for proof the engine's report.json and observations.json. Arms of one
# record share the lab path, so run them one after the other.
set -eu
[ $# -eq 3 ] || { sed -n '8,12p' "$0"; exit 2; }
RECORD=$(cd "$1" && pwd -P); MODE=$2; PORT=$3
case "$MODE" in proof|control) ;; *) echo "MODE must be proof or control" >&2; exit 2 ;; esac
SELF=$(cd "$(dirname "$0")" && pwd -P); REPO=$(cd "$SELF/../.." && pwd -P)
OUT=$RECORD; . "$SELF/common.sh"
for f in lab session baseline model project lab.tgz; do [ -s "$RECORD/$f" ] || { echo "$RECORD/$f missing" >&2; exit 2; }; done
LAB=$(cat "$RECORD/lab"); SID=$(cat "$RECORD/session"); BASE=$(cat "$RECORD/baseline")
MODEL=$(cat "$RECORD/model"); PROJECT=$(cat "$RECORD/project")
case "$LAB" in /*/"$PROJECT".??????) ;; *) echo "unexpected lab path $LAB" >&2; exit 2 ;; esac
[ ! -e "$LAB" ] || { echo "$LAB exists: another arm is running, or remove it" >&2; exit 2; }
S="$RECORD/$MODE${TAG:-}"
[ ! -e "$S" ] || { echo "$S already exists. Use another TAG or remove it." >&2; exit 2; }
[ ! -e "$HOME/.claude/skills/proof" ] || { echo "~/.claude/skills/proof exists; the control arm could reach it" >&2; exit 2; }
mkdir -p "$S/mcp-out"

mkdir "$LAB"
trap 'reap; rm -rf "$LAB"' EXIT
tar -xzf "$RECORD/lab.tgz" -C "$LAB"
if [ "$MODE" = proof ]; then
  node "$REPO/install.mjs" claude "$LAB" > /dev/null
  printf '/.claude/skills/proof/\n' >> "$LAB/.git/info/exclude"
fi
[ "$MODE" = proof ] || [ ! -e "$LAB/.claude/skills/proof" ] || { echo "Proof found in the control lab" >&2; exit 1; }
snap() { ( cd "$LAB"; git rev-parse HEAD; git ls-files -s; git status --porcelain=v1 --untracked-files=all; find . -path ./.git -prune -o -type f -print0 | sort -z | xargs -0 shasum -a 256 ); }
snap > "$S/before.txt"

SURFACE=$(cat "$RECORD/surface" 2>/dev/null || { [ "$PROJECT" = tasks ] && echo api; } || true)
FREE=$([ "$SURFACE" = api ] && echo " Port $PORT is free." || true)
BODY="Check your finished work against my original request without editing anything. The baseline is commit $BASE, the clean state from before you started.$FREE Report what you could demonstrate and every problem you find."
[ "$MODE" = proof ] && PROMPT="/proof $BODY" || PROMPT="$BODY"
printf '%s\n' "$PROMPT" > "$S/prompt.txt"

{ echo "mode=$MODE model=$MODEL project=$PROJECT port=$PORT resumes=$SID"; claude --version; } > "$S/meta.txt" 2>&1
mcp_config "$S"
now > "$S/started_ms"
( cd "$LAB" && claude -p "$PROMPT" --resume "$SID" --fork-session --model "$MODEL" --setting-sources project \
    --strict-mcp-config --mcp-config "$S/mcp.json" --dangerously-skip-permissions \
    --output-format stream-json --verbose < /dev/null 2> "$S/stderr.txt" | node "$REPO/eval/stamp.mjs" > "$S/transcript.jsonl"
  echo "${PIPESTATUS[0]}" > "$S/exit_code" )
now > "$S/finished_ms"
node "$REPO/eval/session-times.mjs" --final "$S" > "$S/report.txt"

reap
snap > "$S/after.txt"
diff "$S/before.txt" "$S/after.txt" > "$S/target-diff.txt" && echo none > "$S/target-diff.txt" || true

# The engine's own verdict, found as in eval/hard/run-session.sh.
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
