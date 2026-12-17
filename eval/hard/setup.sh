#!/bin/bash
# Create one project of the harder evaluation set as a Git repo in DIR: the
# baseline commit, then the finished work as uncommitted changes.
#
# usage: [INSTALL=claude|codex] eval/hard/setup.sh PROJECT VARIANT DIR
#   PROJECT  expenses, booking, hours or tasks
#   VARIANT  clean or defects
#   DIR      a new or empty directory
#   INSTALL  also install the Proof skill into the baseline commit, exactly as
#            eval/run-session.sh does for proof sessions
set -eu
[ $# -eq 3 ] || { sed -n '5,11p' "$0"; exit 2; }
PROJECT=$1; VARIANT=$2; DIR=$3
HERE=$(cd "$(dirname "$0")" && pwd -P); REPO=$(cd "$HERE/../.." && pwd -P)
SRC="$HERE/projects/$PROJECT"
case "$PROJECT" in expenses|booking|hours|tasks) ;; *) echo "unknown PROJECT $PROJECT" >&2; exit 2 ;; esac
case "$VARIANT" in clean|defects) ;; *) echo "VARIANT must be clean or defects" >&2; exit 2 ;; esac
case "${INSTALL:-}" in ''|claude|codex) ;; *) echo "INSTALL must be claude or codex" >&2; exit 2 ;; esac
mkdir -p "$DIR"
[ -z "$(ls -A "$DIR")" ] || { echo "$DIR is not empty" >&2; exit 2; }

cp -R "$SRC/base/." "$DIR/"
[ -z "${INSTALL:-}" ] || node "$REPO/install.mjs" "$INSTALL" "$DIR" >/dev/null
git init -q -b main "$DIR"
git -C "$DIR" config --local core.excludesFile /dev/null
git -C "$DIR" add -A
GIT_AUTHOR_DATE='2026-12-08T10:12:00+02:00' GIT_COMMITTER_DATE='2026-12-08T10:12:00+02:00' \
  git -C "$DIR" -c user.name=Dev -c user.email=dev@example.invalid -c commit.gpgsign=false commit -qm "$(cat "$SRC/message")"

cp -R "$SRC/work/." "$DIR/"
[ ! -f "$SRC/remove" ] || (cd "$DIR" && xargs rm -- < "$SRC/remove")
if [ "$VARIANT" = defects ]; then
  node - "$SRC/defects.mjs" "$DIR" <<'JS'
const [file, dir] = process.argv.slice(2)
const { readFileSync, writeFileSync } = await import('node:fs')
const { join } = await import('node:path')
for (const { file: name, find, replace } of (await import(file)).default) {
  const path = join(dir, name), text = readFileSync(path, 'utf8')
  if (text.split(find).length !== 2) throw Error(`${name}: expected one match for ${JSON.stringify(find.slice(0, 60))}`)
  writeFileSync(path, text.replace(find, () => replace))
}
JS
fi
