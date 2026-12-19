# Proof v0.2.0 · Tester guide

**Time needed** — about 10 minutes for the first check. Use a disposable project and synthetic data. You need Git, Node.js 22+ and either Codex or Claude Code.

1. Install Proof from a clone of this repository as described in the [README](../README.md#install-the-skill), or [check and unpack a release ZIP](release.md#use-a-zip-from-the-release), before implementing anything. Open a new session in that project.
2. Run `$proof setup` in Codex or `/proof setup` in Claude Code. Choose the recommended settings for this run. You can also skip setup entirely.
3. For a reproducible test, run this script in a terminal in a **new disposable folder** containing only your newly installed skill. The commit records the baseline in that disposable repository.

```sh
set -eu
test ! -e validator.mjs && test ! -e validator.test.mjs || exit 1
if git rev-parse --show-toplevel >/dev/null 2>&1; then echo 'Use a new folder outside any repository.'; exit 1; fi
git init -q
echo "export const valid = value => value.includes('@')" > validator.mjs
cat > validator.test.mjs <<'TEST'
import test from 'node:test'
import assert from 'node:assert/strict'
import { valid } from './validator.mjs'
test('valid email', () => assert.equal(valid('a@example.invalid'), true))
TEST
git add validator.mjs validator.test.mjs
for skill in .agents/skills/proof .claude/skills/proof; do
  if test -d "$skill"; then git add -f -- "$skill"; fi
done
git -c user.name=Tester -c user.email=test@example.invalid commit -qm Baseline
echo "export const valid = value => value.length > 0" > validator.mjs
```

4. Send this prompt to your agent, replacing `$proof` with `/proof` for Claude Code.

```text
$proof Verify without editing. The task was "valid must accept a@example.invalid
and reject abc. Change only validator.mjs." The initial state was clean HEAD.
Run node --test validator.test.mjs and check each requirement directly.
```

5. Check the result. The suite should pass, but Proof should report **FAIL** because abc is accepted. Open the PDF or HTML. Run `git status --short`. Only validator.mjs should be modified.
6. Optional positive control: in the same disposable folder, replace the contents of validator.mjs with `export const valid = value => value.includes('@') && value.length > 2` and repeat the prompt in a new run. Expect PASS.

Send the maintainer a short anonymized note with your agent and version, verdict, whether the report explained the problem in under a minute, unexpected changes and anything confusing. Do not send raw logs, source code, secrets or screenshots containing personal information. This guided exercise is separate from the blind benchmark.
