# Proof

**Your AI says it's done. Prove it.**

Proof is a local verification skill for **Codex and Claude Code**. Ask it to check a finished change against your original request. You get a verdict for each requirement, the evidence behind it and a list of anything the agent could not verify. Proof stops before making fixes.

[Try the demo](#try-it-in-one-minute) · [Install](#install-the-skill) · [Run Proof](#run-proof) · [Configure](#choose-your-defaults) · [Read the evidence](#understand-the-verdict)

## What a check looks like

The automated test found a Save button in the HTML. On a phone-sized screen, a panel covered the button. Proof tried a real click and reported **FAIL** even though the test passed.

![Proof report showing a successful desktop save and a mobile panel covering Save](demo/mobile-check.png)

The demo uses isolated Chromium viewports at 1440 × 900 and 390 × 844. It checks both layouts, captures console errors and reloads the desktop form to verify that the saved address persists.

## What to expect

Proof gives you a verdict you can check. It does not make the agent a better bug finder.

- **Defects found:** in our latest test, on 16 defects planted by a separate author, Claude Haiku 5.5 found 5 with Proof and 5 without it.
- **Verdicts:** in that test Proof gave no PASS to any of the 8 defective projects. Without Proof, the agent called 4 of them correct. Proof also failed one of 4 correct projects by mistake.
- **Time:** a check with Proof took between 1.8 and 3.7 times as long as asking the same agent to check its work.

These are small samples with one run each, on Claude only. A PASS means every listed requirement has evidence, not that the code has no defects. The [evaluation notes](eval/self/README.md) have the details.

## Try it in one minute

Use Git and Node.js 22 or newer on macOS or Linux. The CLI has **no npm dependencies**.

```sh
git clone https://github.com/raducr516/proof.git
cd proof
npm run demo
```

The offline demo builds a temporary project and runs a real test. Its validator accepts an invalid address. Expect **“Expected FAIL reproduced”** and paths to the reports. The demo command exits successfully when Proof catches the defect. Open `report.html` to see the evidence. No agent, browser or API key is needed for this example. PDF export is optional.

To reproduce the **mobile** example above, run `python3 demo/verify.py` with Python Playwright and its Chromium browser already installed. Expect one PASS and one FAIL. Both examples leave private run directories for inspection and remove their temporary test projects.

## Install the skill

From the cloned Proof directory, choose the agent you use. Replace the final argument with the absolute path of an existing project. Install before starting the task.

| Agent | Install from the checkout | Invoke in a new session |
|---|---|---|
| Codex | `node install.mjs codex /path/to/project` | `$proof` |
| Claude Code | `node install.mjs claude /path/to/project` | `/proof` |

The installer creates `.agents/skills/proof` for Codex or `.claude/skills/proof` for Claude Code. Each package includes its explicit-invocation policy and license. Existing installations are left intact. To have Proof in every project, use your home folder as the path (`node install.mjs claude ~`).

**Before implementation**, establish a known baseline that includes the skill. For a clean Git project, record the output of `git rev-parse HEAD` and confirm `git status --porcelain --untracked-files=all` is empty. The files of a Proof copy installed in the project do not count as changes while they are untracked. If you have pre-existing changes, keep a record of them. Unknown attribution leaves the scope check incomplete. Never commit private files just to obtain a clean status.

To upgrade, move your existing Proof folder outside the project, install the new version and restart your agent. To uninstall, remove only that Proof folder. Saved preferences and reports are separate.

## Run Proof

After the agent finishes a change, invoke Proof in the same conversation. It can reuse the original request and any corrections. Use the prefix for your agent.

**Codex**

```text
$proof Check the original requirements without editing. Include a Markdown report.
```

**Claude Code**

```text
/proof Verify the finished change. Check mobile interactions and export a PDF.
```

In a fresh conversation, provide the original task, allowed files, the known starting state and the local test command. Include the local URL for web checks. For example, if the baseline statement is true:

```text
$proof Verify without editing. The task was "Show Invalid email for abc.
Keep the saved address after reload. Save must work on desktop and mobile.
Change only app/index.html." The project was clean at HEAD before this task
and there have been no commits since. Use node --test app/smoke.test.mjs
and http://127.0.0.1:8765 with test@example.invalid.
```

Browser checks need local browser and console access. A missing tool leaves the affected checks unconfirmed. The agent replies in your language. The CLI and report templates are in English.

## Choose your defaults

Run `$proof setup` or `/proof setup` to accept the creator preset or customize it. Ordinary checks skip the questionnaire.

| Setting | Recommended by the creator | Alternatives |
|---|---|---|
| Verification | Standard · all required checks | Quick · critical checks first, Deep · add boundary and regression checks |
| PDF alongside chat | On FAIL or INCOMPLETE | Always, only on request |
| Evidence | Relevant screenshots and short sanitized excerpts | Issues only, details for every check |

One-off requests override saved preferences. Save settings only for the current project or for all projects. Project settings live under a hash of the project path in `~/.proof/`. Global preferences live in `~/.proof/config.json`. Quick mode cannot turn a missing check into a pass.

## Understand the verdict

| Verdict | Exit | Meaning |
|---|---:|---|
| **PASS** | 0 | All declared requirements and required controls have accepted evidence. |
| **FAIL** | 1 | At least one failure is demonstrated in a valid run. Other checks may still be blocked. |
| **INCOMPLETE** | 2 | Evidence is missing, a criterion is unclear, the environment is blocked or the run is invalid. |

The count covers functional requirements only. **SUITE** checks automated tests. A requirement can list **cases**, such as two output formats, and passes only when each one has its own observed value. **Variants** named once for the whole run, such as text and `--json`, are combined with every requirement. **SCOPE** checks change boundaries. When the task allows changes anywhere, the brief says so and SCOPE lists the changed files. A web run adds **DESKTOP**, **MOBILE** and **CONSOLE**. A run on a desktop app adds **DESKTOP** and **CONSOLE**, without MOBILE. The app must then work at every window size in the brief, and the report says where those sizes come from. The agent takes them from the task or the app's own configuration and asks you at the start only when they are unclear. An API or command-line run adds **HTTP** or **EXIT**, taken from the requirement lines when they show the status of both valid and invalid input. Deep web verification adds **NETWORK** and **OVERFLOW**.

Every valid completed run includes `report.json`, evidence and a digest manifest in a private folder outside the project. Ask for Markdown, standalone HTML or PDF. PDF export uses local Chrome or Chromium and falls back to HTML when unavailable. Set `PROOF_CHROME` to an absolute, trusted browser executable path for custom installations.

### Reopen or compare reports

From the Proof checkout, set the CLI path before changing to the target project. Use actual run paths printed by Proof.

```sh
CLI="$PWD/skills/proof/scripts/proof.mjs"
cd /path/to/project
node "$CLI" replay /path/to/run --pdf
node "$CLI" diff /path/to/old-run /path/to/new-run
```

Replay verifies saved digests without rerunning tests. Diff compares check IDs and criteria, and returns the newer verdict's exit code. See the [skill instructions and JSON examples](skills/proof/SKILL.md) for manual collection.

## Trust boundaries

- Run only trusted, non-mutating commands. The wrapper captures output and exit status but does not sandbox test code. It stops the command and everything it started after 120 seconds, or after the `suiteTimeout` set in the brief (up to 1800), and at 16 MiB of output. Long logs are shortened in the middle when saved.
- Automatic suite grading reads Node TAP and the summaries of pytest, unittest, Jest, Vitest, Mocha, `go test -v` and `cargo test`. For `npm test` and other package scripts (pnpm, Yarn, `node --run`) Proof adds `--test-reporter=tap` to `NODE_OPTIONS`, keeps any options already set and shows the variable in the recorded action. It adds nothing when the user or the script being run already chooses a reporter. Python commands run with `PYTHONDONTWRITEBYTECODE=1`. A direct `go test` gets `-v -count=1`, because Go otherwise hides skipped tests and may answer from its cache. Skipped, empty, partial or unrecognized results stay INCOMPLETE. After an unrecognized result with exit code 0, or a reporter conflict caused by that variable, one more capture is allowed in the same run, and the report shows both.
- Git checks compare HEAD, the index and non-ignored working files at checkpoints. They cannot detect every transient edit or external side effect. Edits hidden with `assume-unchanged` or `skip-worktree` leave SCOPE incomplete. Submodules and nested worktrees count as one entry. Explicit no-Git mode can attest source stability only.
- An agent still decides which requirements to extract and whether evidence is relevant. Hashes detect changes relative to the stored manifest. Someone able to rewrite all run files can also replace those hashes.
- Use synthetic inputs. Review screenshots, metadata and logs before sharing. Text filtering is limited. The Proof CLI has no telemetry. Your agent and test commands have their own data policies.

## Development

Run `npm test` from the checkout. The [evaluation protocol](eval/cases.md) describes the comparison with and without Proof. The Codex runs on this version and the user pilot remain open.

[Tester guide](docs/testers.md) · [Next steps](docs/next-steps.md) · [Release checklist](docs/release.md) · [MIT license](LICENSE)
