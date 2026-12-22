# Proof v0.3.0 release checklist

This is a release candidate. Keep the GitHub release in draft until the owner authorizes publication.

## Reproduce the build

Start in a clean checkout of the exact candidate commit. The builder uses Python 3's standard library and Node.js. The skill itself only needs Node.js and Git.

```sh
npm test
npm run demo
python3 demo/verify.py
DIST=$(mktemp -d)
python3 scripts/release.py "$DIST"
(cd "$DIST" && shasum -a 256 -c SHA256SUMS)
```

The browser demo requires Python Playwright and its Chromium installation. The validator demo deliberately produces a failing verdict while its automated test passes. The browser demo must produce a passing case and a blocked mobile case. Open the failure PDF and check its captions, screenshots and text. If Chromium cannot print locally, verify the standalone HTML fallback and repeat PDF validation on a supported host.

## Use a ZIP from the release

Download the ZIP for your agent and the SHA256SUMS file to the same directory. Check that the calculated hash matches the corresponding entry in the manifest. On macOS, for example:

```sh
shasum -a 256 proof-codex-v0.3.0.zip
grep 'proof-codex-v0.3.0.zip' SHA256SUMS
```

After verifying the hash, unpack **one** archive into your project's agent directory. Each archive already contains a top-level `proof/` folder. Choose an existing project and keep existing skill copies intact.

```sh
PROJECT=/absolute/path/to/project
# Codex
test -d "$PROJECT" && test ! -e "$PROJECT/.agents/skills/proof" && mkdir -p "$PROJECT/.agents/skills" &&
  unzip -n proof-codex-v0.3.0.zip -d "$PROJECT/.agents/skills"

# Claude Code
test -d "$PROJECT" && test ! -e "$PROJECT/.claude/skills/proof" && mkdir -p "$PROJECT/.claude/skills" &&
  unzip -n proof-claude-v0.3.0.zip -d "$PROJECT/.claude/skills"
```

Start a new session and invoke `$proof setup` or `/proof setup`. Ordinary editing requests should not activate Proof. Use the [README](../README.md) for a complete verification example.

## Before publishing

- Confirm the candidate SHA matches the reviewed tree and all four [CI jobs](https://github.com/raducr516/proof/actions/workflows/verify.yml) pass on Node 22, 24 and 26 on Linux and Node 24 on macOS.
- Test both ZIPs from a fresh download. Verify checksums and the MIT license. Confirm the archives contain no private evidence, chat transcripts or machine-specific settings.
- Inspect Git history, commit author metadata and attachments for private data. A clean secret scan does not guarantee that commit metadata is suitable for public distribution. Decide whether to use a clean public repository or expose the existing history.
- Complete the [paired agent evaluation](../eval/cases.md). Require correct reasoning for all 20 Proof verdicts, no invented evidence and no unintended edits. Record control sessions separately. The demo and CLI tests do not count as paired sessions.
- Run the voluntary pilot with five developers and three tasks each. Keep personal data outside the repository. Review false passes, comprehension and voluntary reuse against the thresholds in the evaluation protocol.
- Get the owner's publication decision. Confirm the release target and default branch before publishing. Verify unauthenticated installation only after publication. Do not advertise additional agent integrations until tested.
