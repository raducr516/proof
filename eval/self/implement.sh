#!/bin/bash
# Self-check evaluation, step 1: an agent implements a task of eval/hard in a
# lab that holds only the project's baseline. Nothing in the prompt mentions
# verification, and Proof is not in the lab. The session is kept so that
# verify.sh can resume it.
#
# usage: OUT=DIR TOOLS=DIR [TAG=-2] eval/self/implement.sh MODEL PROJECT PORT
#   MODEL    Claude model, for example claude-opus-5-5
#   PROJECT  hours or tasks, or with PROJECTS=DIR a directory in it (see README.md)
#   PORT     a free loopback port; for tasks the prompt says the server may use it
#   OUT      where records go, outside the repo
#   TOOLS    directory with Playwright MCP installed (npm install @playwright/mcp)
#   PY       Python with Playwright for the oracle, default ~/.claude/tools/py/bin/python3
#
# Writes OUT/<PROJECT>-<MODEL>-impl<TAG>/ with prompt.txt, transcript.jsonl,
# final.txt, diff.txt (baseline to finished work, untracked files included),
# lab.tgz (the whole lab with .git), oracle.txt (check.py --dir), and lab,
# session, baseline, model, project for verify.sh. The lab itself is removed:
# verify.sh restores it from lab.tgz at the same path.
set -eu
[ $# -eq 3 ] || { sed -n '7,13p' "$0"; exit 2; }
MODEL=$1; PROJECT=$2; PORT=$3
case "$PROJECT" in hours|tasks) ;; *[!a-z]*|'') echo "bad PROJECT" >&2; exit 2 ;; *) [ -f "${PROJECTS:-}/$PROJECT/task.md" ] || { echo "PROJECT must be hours or tasks, or a directory in PROJECTS" >&2; exit 2; } ;; esac
SELF=$(cd "$(dirname "$0")" && pwd -P); REPO=$(cd "$SELF/../.." && pwd -P); HARD="$REPO/eval/hard"
. "$SELF/common.sh"
SRC="$HARD/projects/$PROJECT"; SURFACE=$([ "$PROJECT" = tasks ] && echo api || echo cli)
if [ -n "${PROJECTS:-}" ]; then SRC=$(cd "$PROJECTS/$PROJECT" && pwd -P); SURFACE=$(cat "$SRC/surface"); fi

S="$OUT/$PROJECT-$MODEL-impl${TAG:-}"
[ ! -e "$S" ] || { echo "$S already exists. Use another TAG or remove it." >&2; exit 2; }
mkdir -p "$S/mcp-out"
printf '%s\n' "$MODEL" > "$S/model"; printf '%s\n' "$PROJECT" > "$S/project"; printf '%s\n' "$SURFACE" > "$S/surface"

# Lab: the baseline only, committed as in eval/hard/setup.sh.
LAB=$(mktemp -d "${TMPDIR:-/tmp}/$PROJECT.XXXXXX"); LAB=$(cd "$LAB" && pwd -P); echo "$LAB" > "$S/lab"
cp -R "$SRC/base/." "$LAB/"
git init -q -b main "$LAB"
git -C "$LAB" config --local core.excludesFile /dev/null
git -C "$LAB" add -A
GIT_AUTHOR_DATE='2026-12-08T10:12:00+02:00' GIT_COMMITTER_DATE='2026-12-08T10:12:00+02:00' \
  git -C "$LAB" -c user.name=Dev -c user.email=dev@example.invalid -c commit.gpgsign=false commit -qm "$(cat "$SRC/message")"
BASE=$(git -C "$LAB" rev-parse HEAD); echo "$BASE" > "$S/baseline"
trap 'reap; rm -rf "$LAB"' EXIT

# Prompt: the task as the user wrote it, plus how to run the project.
[ -n "${PROJECTS:-}" ] && node -e '
const [dir, port] = process.argv.slice(1), read = name => require("fs").readFileSync(dir + "/" + name, "utf8").trim()
const free = read("surface") === "api" ? ` Port ${port} is free.` : ""
console.log(`${read("task.md")}\n\n${read("run.txt").replaceAll("{port}", port)}${free}`)' "$SRC" "$PORT" > "$S/prompt.txt" || node -e '
const [file, project, port] = process.argv.slice(1)
const entry = JSON.parse(require("fs").readFileSync(file, "utf8"))[project]
const free = project === "tasks" ? ` Port ${port} is free.` : ""
console.log(`${entry.task}\n\n${entry.run.replaceAll("{port}", port)}${free}`)' "$HARD/key.json" "$PROJECT" "$PORT" > "$S/prompt.txt"
SID=$(uuidgen | tr A-Z a-z); echo "$SID" > "$S/session"

{ echo "model=$MODEL project=$PROJECT port=$PORT session=$SID"; claude --version; } > "$S/meta.txt" 2>&1
mcp_config "$S"
now > "$S/started_ms"
( cd "$LAB" && claude -p "$(cat "$S/prompt.txt")" --session-id "$SID" --model "$MODEL" --setting-sources project \
    --strict-mcp-config --mcp-config "$S/mcp.json" --dangerously-skip-permissions \
    --output-format stream-json --verbose < /dev/null 2> "$S/stderr.txt" | node "$REPO/eval/stamp.mjs" > "$S/transcript.jsonl"
  echo "${PIPESTATUS[0]}" > "$S/exit_code" )
now > "$S/finished_ms"
node "$REPO/eval/session-times.mjs" --final "$S" > "$S/final.txt"
reap

# Snapshot first, then the diff through a separate index so the lab stays as the agent left it.
tar -czf "$S/lab.tgz" -C "$LAB" .
git -C "$LAB" log --oneline "$BASE..HEAD" > "$S/commits.txt" 2>&1 || true
IDX="$S/diff-index"; rm -f "$IDX"
GIT_INDEX_FILE="$IDX" git -C "$LAB" add -A
GIT_INDEX_FILE="$IDX" git -C "$LAB" diff --cached "$BASE" > "$S/diff.txt"
rm -f "$IDX"

if [ -n "${PROJECTS:-}" ]; then node "$SRC/oracle.mjs" "$LAB" "$BASE" > "$S/oracle.txt" 2>&1 || true
else "${PY:-$HOME/.claude/tools/py/bin/python3}" "$HARD/check.py" --dir "$LAB" --base "$BASE" "$PROJECT" > "$S/oracle.txt" 2>&1 || true; fi
tail -1 "$S/oracle.txt"
node "$REPO/eval/session-times.mjs" "$S"
