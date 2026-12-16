# Proof · Work after the private build

Start with the existing candidate. Keep the GitHub repository private until the owner explicitly approves publication. Spend the next sessions on evidence from real users.

| Order | Work | Completion criterion |
|---|---|---|
| 1 | Maintainer distributes the matching ZIP, checksum and [tester guide](testers.md) to a small opt-in group. | Confirm first installation on Codex and Claude Code, one correct FAIL, one correct PASS and unchanged files after verification. |
| 2 | Turn each wrong verdict or installation blocker into a small regression fixture. | Fix false PASS results first. Run the fixture and the Node 22/24/26 matrix after each change. |
| 3 | Run the [controlled comparison](../eval/cases.md) in batches. Start with A and B on each agent with and without Proof. | Eight initial sessions, then 40 total. Record real results in eval/results.csv, retain failures and repeat discordant pairs separately. Require correct explanations for 20/20 Proof verdicts. |
| 4 | Invite five consenting developers to try three real tasks each. Keep an anonymized copy of eval/pilot.csv outside Git. | Zero false passes, 12/15 reports understood in less than a minute and 3/5 voluntary repeat users. |
| 5 | Rank unsupported test runners by observed blockers. Add the most requested adapter first. | Pass, failure, empty, skipped, timeout and missing dependency fixtures. Compare against standard mode before adding more automation. |
| 6 | Review [release gates](release.md), history and author metadata. Choose public history and branch with the owner. | Only with explicit approval, publish a version pinned to a green commit and verify a clean download. |

**Status 17 Dec 2026** — Step 3: the first 8 sessions (A, B × Claude Code, Codex × Proof, control) are in eval/results.csv. All 8 verdicts were correct and there were no target changes. Proof took about 2–4× longer than control. Both Claude Proof sessions repeated a run after a generic evidence rejection, so the engine now names the exact reason. Next: cases C–J. The v0.2.0 tester ZIP predates this fix.

For a low-cost restart, read this file, inspect `git status -sb`, `gh run list -L 3` and `gh release list`, then begin at the first unmet criterion. Do not repeat the technical demo as a substitute for new user evidence.
