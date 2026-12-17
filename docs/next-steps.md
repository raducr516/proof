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
- **Harder set (0c827f7, Claude, 16 sessions):** Proof and control each found 17 of 17 planted defects, so detection on this set is equal. Two unplanted defects turned up in the clean variants and were reproduced by hand: both modes found the tie order in hours; only Proof found that DELETE during a pending PATCH crashes the tasks server. Proof made no false claim, control made one. One run per cell.
- **Harder set, cost:** Proof took +188% on the defects variants (485 s against 168 s) and +77% on three clean ones (346 s against 196 s). The 50–80% target is not met on multi-requirement work. The hours clean pair is left out because the Mac slept during it.
- **Harder set, verdicts:** no clean variant got PASS. Two were real defects. The other two were INCOMPLETE for bookkeeping: no path rules in the task, and a row the agent left out. `npm test` output was not recognized in 7 of 8 sessions, which caused repeated runs or an INCOMPLETE suite.
- **Fixes after the harder set (after 547fbb7):** package scripts such as `npm test` are read as TAP through `NODE_OPTIONS`, with one more exec allowed after an unrecognized zero exit. An omitted row keeps the run open for repair instead of sealing it. A brief must state path rules or `noPathLimits:true`, checked at init. The clean `hours` and `tasks` work no longer has the three unplanted defects (see eval/hard/README.md). Probes print a value once when contexts agree and take DESKTOP, MOBILE and CONSOLE from the same flows. None of this has been measured in a session yet.
- **Harder set, round 2 (ded55fb, Claude, Proof only, 7 of 8 sessions):** 17 of 17 planted defects again. Expenses and booking clean now get PASS, and no session needed a second run. Hours clean got FAIL for rounding 1.005 to 1.00, which is real but debatable. Tasks clean did not run because of the Claude usage limit. Time against the round 1 controls: +140% on defects (403 s against 168 s), +95% on clean (347 s against 178 s). The 50–80% target is still not met.
- **Next for speed:** report all repair problems at once (tasks defects needed four rounds for one shared observation), let R and HTTP/EXIT rows share an observation that proves both, and let a shell probe write the log to a file instead of the agent retyping it.
- **Shared probe log (9a6b2bd):** a probe's output is pasted once and Proof takes each result from its labelled line. Before it, Claude retyped evidence in pieces and most `actual` values had never been printed by a command.
- **Third cohort (9a6b2bd):** 16/16 correct so far, 0 false PASS, no repairs, no target changes. Every `actual` was really printed by a command on both agents. Claude is complete (10/10). Codex A–D and the harder set on Codex wait for the owner to say when to run them.
- **Speed against control:** Claude +68% (nine cases, without D), Codex +65% (six cases). The target of 50–80% is met on these totals. Single cases range from +26% to +120%. Controls were measured earlier the same day, one run each.
- **Case D** now runs under eval/no-browser.sb. Run sessions with eval/run-session.sh and summarize them with eval/session-times.mjs.

For a low-cost restart, read this file, inspect `git status -sb`, `gh run list -L 3` and `gh release list`, then begin at the first unmet criterion. Do not repeat the technical demo as a substitute for new user evidence.
