# Proof

**Your AI says it's done. Prove it.**

Proof checks a local change against the original request, collects evidence and stops before fixes. Invoke it explicitly in Codex or Claude Code. The agent replies in your language. The local CLI and exported reports use English.

| Address form demo | Automated test | Desktop | Mobile | Proof |
|---|---|---|---|---|
| Save and reload a valid address | PASS | PASS | PASS | **PASS** |
| Same form with a panel over Save on mobile | PASS | PASS | FAIL | **FAIL** |

The test only looks for a Save button in HTML. At 390 × 844 a real click hits the panel. The second run reports **2/3 requirements confirmed** and names the failed checks R3 and MOBILE. Those IDs describe one defect. [Run both cases locally](#run-the-demo).

## Install from this checkout

Use Node.js 22+ and Git. No npm dependencies or network access are required for the CLI. Browser checks need an agent with local browser and console access. PDF export uses an installed Chrome or Chromium.

From the Proof repository, run one command before starting the task. Use a project you control. The installer refuses to overwrite an existing skill.

```sh
node install.mjs codex /absolute/path/to/project
# Or for Claude Code
node install.mjs claude /absolute/path/to/project
```

Open a new session in that project. The installer puts the skill under `.agents/skills/proof` for Codex or `.claude/skills/proof` for Claude Code, with the appropriate explicit-invocation policy. To uninstall, remove only that installed copy. If the copy is untracked, record it as part of your baseline before implementation. For a known clean history use a project with the skill already included in the initial commit.

After implementation invoke `$proof` in Codex or `/proof` in Claude Code in the conversation with the original request. In a new conversation include the active requirements, restrictions, known initial state, local test command and any local URL.

> $proof Verify the original request without editing. Only app/index.html may change. The project was clean at HEAD before this task and there have been no commits since. Use node --test app/smoke.test.mjs and the local server at http://127.0.0.1:8765.

Use the baseline statement only if true. Unknown attribution blocks SCOPE. A passing run requires evidence for every declared requirement and control.

## Configure on request

Use `$proof setup` or `/proof setup` to choose the creator preset or customize. A regular check skips the questionnaire.

| Preference | Creator recommendation | Other choices |
|---|---|---|
| Verification | Standard, all required checks | Quick, deep |
| PDF alongside chat | On FAIL or INCOMPLETE | Always, on request |
| Evidence | Selected screenshots and short sanitized excerpts | Issues only, all checks |

For a one-off export, ask for a PDF, Markdown or HTML in the same request. Settings apply to this run unless you choose to save. The CLI keeps project preferences in `~/.proof/<project-hash>.json` and global ones in `~/.proof/config.json`. A flag wins over the brief, then project, global and creator defaults. The target directory stays untouched.

## Run the demo

```sh
npm test
# Optional end-to-end example using existing Python Playwright and Chromium
python3 demo/verify.py
```

The example creates disposable Git projects and separate private evidence directories, opens local files, runs a real suite, takes screenshots and validates both verdicts. It prints the directories to inspect. The failing example generates a PDF when Chromium is available. You can also follow the [manual protocol](eval/cases.md) with an agent. The examples are technical checks. [Paired agent measurements](eval/results.csv) and [the voluntary pilot](eval/pilot.csv) remain open.

## CLI and artifacts

Set CLI to the absolute path of `skills/proof/scripts/proof.mjs`, then work from the target root. See the [skill](skills/proof/SKILL.md) for complete input examples.

```sh
node "$CLI" config
RUN=$(mktemp -d)
# Write brief.json in RUN with run equal to the directory basename.
node "$CLI" init "$RUN"
node "$CLI" exec "$RUN" -- node --test
# Continue after codes 1 or 2. Add manual evidence and observations.json.
node "$CLI" "$RUN" --md --html
# Reopen the recorded result without executing commands or testing current sources.
node "$CLI" replay "$RUN" --pdf
node "$CLI" diff "$OLD_RUN" "$RUN"
```

- **PASS (0)** means all declared requirements and required checks have accepted evidence. **FAIL (1)** means a demonstrated failure in a valid run, even if other checks are missing. **INCOMPLETE (2)** means invalid inputs, changed sources, a blocker or missing evidence without a demonstrated failure. Initialization and settings use 0 for successful operation. Diff returns the newer report's code.
- **Scope.** Proof resolves the known baseline, compares staged, unstaged, committed and untracked paths, and checks literal directory and file rules. Forbidden paths take precedence. It compares source contents, HEAD and index at checkpoints. Git-ignored untracked files, transient changes between snapshots and external side effects are outside this guarantee. No-Git mode requires explicit `--no-git`. Only `stabilityOnly:true` without historical rules can pass there.
- **Suite.** The wrapper records argv, exit code, duration and a filtered log, with a 120-second limit and bounded output. It requests TAP for direct `node --test` invocations. Only recognized Node TAP summaries are graded automatically. Omitted, empty and unrecognized suites remain incomplete. Run only trusted, non-mutating local commands. The wrapper does not sandbox them.
- **Evidence.** `init` fixes the brief before testing. Proof produces `report.json` and a digest manifest at finalization. Do not redirect output into these files. Replay checks stored digests, including screenshots. Editing the entire run and its digests can defeat these checks. The agent still judges the completeness of requirements, relevance of evidence and provenance of the baseline. Start a fresh run for a changed task or legacy v0.1 folder.
- **Export.** Add `--md`, `--html`, `--pdf` or `--no-pdf`. PDF uses a temporary Chromium profile and falls back to standalone HTML if unavailable. Set `PROOF_CHROME` to an absolute trusted executable path for custom installations. Check returned files and warnings. Review screenshots and logs before attaching or sharing. Automatic text filtering is limited and cannot remove private pixels or image metadata. Delete private run folders when no longer needed.

Local development build. No hosted service, telemetry, automatic fixes, remote comments or public release.
