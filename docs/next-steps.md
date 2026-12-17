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

**Status 17 Dec 2026**

- **Step 3, first cohort (A–J):** the full cohort is recorded in eval/results.csv.
  - Proof: 19/19 correct verdicts, 0 false PASS.
  - Control: 14/19 correct and 1 false PASS (Codex, E: console error mentioned only as a side note). The other misses are ambiguous conclusions on E and H and FAIL instead of INCOMPLETE on I.
  - No target changes.
- **Case D is still open for Codex:** with the Chromium cache hidden, Codex reached WebKit. It needs an environment with no browser at all.
- **Speed (Claude, cases B, C, E, F, H, compared with control):** v1 took +227%. Now Proof:
  - keeps a run open to repair malformed evidence;
  - writes inline `output` evidence itself;
  - captures the suite during `init`;
  - leaves screenshots optional at standard level.

  That brings the total to +78% (247s vs 139s), with all verdicts still correct.
- **Speed on Codex (same five cases):** v1 took +234%, v3 takes +188% (597s vs 207s). Tokens fell from about 40k to 23k per session. Codex no longer reads the engine source or repeats runs, and all verdicts are correct. The remaining gap is the agent's own reasoning time, so measure per-step timing (`codex exec --json`) next.
- **The v0.2.0 tester ZIP predates these changes.**

For a low-cost restart, read this file, inspect `git status -sb`, `gh run list -L 3` and `gh release list`, then begin at the first unmet criterion. Do not repeat the technical demo as a substitute for new user evidence.
