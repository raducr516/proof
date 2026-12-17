# Proof · Work after the private build

Start with the existing candidate. Keep the GitHub repository private until the owner explicitly approves publication. Spend the next sessions on evidence from real users.

| Order | Work | Completion criterion |
|---|---|---|
| 1 | Owner gives a small opt-in group access to the repository and the [tester guide](testers.md). | Confirm first installation on Codex and Claude Code, one correct FAIL, one correct PASS and unchanged files after verification. |
| 2 | Turn each wrong verdict or installation blocker into a small regression fixture. | Fix false PASS results first. Run the fixture and the Node 22/24/26 matrix after each change. |
| 3 | Run the [controlled comparison](../eval/cases.md) in batches. Start with A and B on each agent with and without Proof. | Eight initial sessions, then 40 total. Record real results in eval/results.csv, retain failures and repeat discordant pairs separately. Require correct explanations for 20/20 Proof verdicts. |
| 4 | Invite five consenting developers to try three real tasks each. Keep an anonymized copy of eval/pilot.csv outside Git. | Zero false passes, 12/15 reports understood in less than a minute and 3/5 voluntary repeat users. |
| 5 | Rank unsupported test runners by observed blockers. Add the most requested adapter first. | Pass, failure, empty, skipped, timeout and missing dependency fixtures. Compare against standard mode before adding more automation. |
| 6 | Review [release gates](release.md), history and author metadata. Choose public history and branch with the owner. | Only with explicit approval, publish a version pinned to a green commit and verify a clean download. |

**Status 17 Dec 2026**

- **Delivery:** by pushing to this private branch. The owner does not want a tester ZIP rebuilt. Step 1 therefore needs the owner to give testers access to the repository.
- **Evidence check repaired (46b5c67):** inline evidence had been compared with a header Proof wrote itself, so any paraphrase passed. `actual` must now occur in the output. The speed figures recorded before this fix (+78% Claude, +188% Codex) used the weaker check.
- **First cohort (older engine):** Proof 19/19 correct verdicts, control 14/19 with one false PASS. Codex D had no valid session.
- **Second cohort (46b5c67, A–J on both agents):** 19/20 correct, 0 false PASS, no target changes. The miss is J on Claude, INCOMPLETE instead of PASS, caused by an automatic favicon.ico 404 logged without its URL. After SKILL.md asked for the URL, 11 of 11 repeats were correct, including J three times. The 20/20 gate still needs one clean cohort on a single version.
- **Detection:** in every case with a real defect (B, C, E, F, H) the control agents also found it. This set shows clearer verdicts, not more problems found. Measuring the target needs harder cases.
- **Speed against control:** Claude +95% on seven cases after the console fix (+130% before it), Codex +118% on nine cases. The target is 50–80%.
- **Open: evidence is not always raw.** Comparing each `actual` with what commands really printed: Codex 97/97, Claude 37/113. One browser probe returns everything, but every check needs a different output, so Claude retypes it in pieces. The values were right, yet the file is not raw output, and retyping takes about 14 s per session. Next: let checks share one captured probe log, each with its own excerpt.
- **Case D** now runs under eval/no-browser.sb. Run sessions with eval/run-session.sh and summarize them with eval/session-times.mjs.

For a low-cost restart, read this file, inspect `git status -sb`, `gh run list -L 3` and `gh release list`, then begin at the first unmet criterion. Do not repeat the technical demo as a substitute for new user evidence.
