# Proof · Next steps

The repository is public since 19 Dec 2026. Spend the next sessions on evidence from real users.

| Order | Work | Completion criterion |
|---|---|---|
| 1 | Owner invites a small opt-in group to try the [tester guide](testers.md). | Confirm first installation on Codex and Claude Code, one correct FAIL, one correct PASS and unchanged files after verification. |
| 2 | Turn each wrong verdict or installation blocker into a small regression fixture. | Fix false PASS results first. Run the fixture and the Node 22/24/26 matrix after each change. |
| 3 | Run the [controlled comparison](../eval/cases.md) in batches. Start with A and B on each agent with and without Proof. | Eight initial sessions, then 40 total. Record real results in eval/results.csv, retain failures and repeat discordant pairs separately. Require correct explanations for 20/20 Proof verdicts. |
| 4 | Invite five consenting developers to try three real tasks each. Keep an anonymized copy of eval/pilot.csv outside Git. | Zero false passes, 12/15 reports understood in less than a minute and 3/5 voluntary repeat users. |
| 5 | Rank unsupported test runners by observed blockers. pytest, unittest, Jest, Vitest, Mocha, Go and Cargo are in. Add the most requested one next. | Pass, failure, empty, skipped, timeout and missing dependency fixtures. Compare against standard mode before adding more automation. |
| 6 | Review [release gates](release.md), history and author metadata. Choose public history and branch with the owner. | Only with explicit approval, publish a version pinned to a green commit and verify a clean download. |

**Status 24 Dec 2026**

- **Added:** profile `desktop` for programs with their own window. It asks for DESKTOP at every size in `windows` and for CONSOLE, not MOBILE. Until now an interface change in such a program could not get PASS. `windowSource` puts the origin of the sizes in the report. Covered by unit tests, not yet tried by an agent on a real desktop app.

**Status 22 Dec 2026, second pass (0.3.0)**

- **Added:** Mocha, `go test` and `cargo test` summaries. EXIT and HTTP are taken from the requirement lines, so a forgotten line no longer costs a PASS. DESKTOP and MOBILE are too, when every requirement line that names one viewport names both. Questions the request never raises are no longer entered as ambiguous requirements, which had blocked PASS.
- **Known sets on 6529e69 (Claude Opus 5.5):** A–J 10 of 10 correct. Harder set 17 of 17 defects, and all four correct variants got PASS for the first time. Control also found 17 of 17. Time on the harder set: 838 s against 457 s in the same hour (+83%), just above the 50–80% target.
- **Independent defects ([eval/self](../eval/self/README.md), round 3, Haiku 5.5):** Proof 5 of 16, control 5 of 16, at 3.7 times the time. Proof gave no PASS on defective work and one wrong FAIL on correct work. So there is no evidence that Proof finds more defects. What it adds is a verdict tied to evidence and fewer false statements that all is well.
- **Tried and not adopted:** asking for each option together with the others (branch `options`): 7 of 16, but two PASS verdicts on defective work.
- **Next idea, not built:** the misses come from testing one easy example per rule. A rule that refuses input needs several kinds of bad value, and a rule about a list needs its middle. Any change for this needs yet another set of defects to measure it.
- **Decided with the owner:** v0.3.0 stays a draft until a few real testers have tried it. Proof is presented as a verdict with evidence, not as a way to find more defects.
- **Still open:** Codex waits for the owner. Steps 1 and 4 need real testers.

**Status 22 Dec 2026, first pass (0.3.0)**

- **Fixed:** release ZIPs lacked `tap.cjs`, so `npm test` could not be captured from them. Edits hidden with `assume-unchanged` or `skip-worktree` passed SCOPE. An uncommitted Proof install failed SCOPE. Submodules and nested worktrees stopped `init`. A timed-out suite left processes behind. Suites over 1 MiB and Node coverage tables were not graded. The installer created a folder from a mistyped path.
- **Added:** pytest, unittest, Jest and Vitest summaries (step 5 below, done without waiting for user reports), `cases`, `variants`, `suiteTimeout`, the names of files that changed during a run, and a macOS CI job.
- **Self-check, second round ([eval/self](../eval/self/README.md)):** 7 of 12 planted defects in both runs of the final version, control 5 of 12, the previous version 4 of 12. No false PASS in those 12 runs. The features were designed on this same set, so it needs new defects before any claim. Proof took about three times as long as control.
- **Open then, see the second pass above:** EXIT and HTTP lines, option combinations, the harder set on 0.3.0, Mocha, Go and Cargo.

**Status 17 Dec 2026**

- **Delivery:** by pushing to this branch. Testers clone the public repository; no tester ZIP is rebuilt.
- **Evidence check repaired (46b5c67):** inline evidence had been compared with a header Proof wrote itself, so any paraphrase passed. `actual` must now occur in the output. The speed figures recorded before this fix (+78% Claude, +188% Codex) used the weaker check.
- **First cohort (older engine):** Proof 19/19 correct verdicts, control 14/19 with one false PASS. Codex D had no valid session.
- **Second cohort (46b5c67, A–J on both agents):** 19/20 correct, 0 false PASS, no target changes. The miss is J on Claude, INCOMPLETE instead of PASS, caused by an automatic favicon.ico 404 logged without its URL. After SKILL.md asked for the URL, 11 of 11 repeats were correct, including J three times. The 20/20 gate still needs one clean cohort on a single version.
- **Detection:** in every case with a real defect (B, C, E, F, H) the control agents also found it. This set shows clearer verdicts, not more problems found. Measuring the target needs harder cases.
- **Harder set (0c827f7, Claude, 16 sessions):** Proof and control each found 17 of 17 planted defects, so detection on this set is equal. Two unplanted defects turned up in the clean variants and were reproduced by hand: both modes found the tie order in hours; only Proof found that DELETE during a pending PATCH crashes the tasks server. Proof made no false claim, control made one. One run per cell.
- **Harder set, cost:** Proof took +188% on the defects variants (485 s against 168 s) and +77% on three clean ones (346 s against 196 s). The 50–80% target is not met on multi-requirement work. The hours clean pair is left out because the Mac slept during it.
- **Harder set, verdicts:** no clean variant got PASS. Two were real defects. The other two were INCOMPLETE for bookkeeping: no path rules in the task, and a row the agent left out. `npm test` output was not recognized in 7 of 8 sessions, which caused repeated runs or an INCOMPLETE suite.
- **Fixes after the harder set (after 547fbb7):** package scripts such as `npm test` are read as TAP through `NODE_OPTIONS`, with one more exec allowed after an unrecognized zero exit. An omitted row keeps the run open for repair instead of sealing it. A brief must state path rules or `noPathLimits:true`, checked at init. The clean `hours` and `tasks` work no longer has the three unplanted defects (see eval/hard/README.md). Probes print a value once when contexts agree and take DESKTOP, MOBILE and CONSOLE from the same flows. None of this has been measured in a session yet.
- **Harder set, round 2 (ded55fb, Claude, Proof only, 7 of 8 sessions):** 17 of 17 planted defects again. Expenses and booking clean now get PASS, and no session needed a second run. Hours clean got FAIL for rounding 1.005 to 1.00, which is real but debatable. Tasks clean did not run because of the Claude usage limit. Time against the round 1 controls: +140% on defects (403 s against 168 s), +95% on clean (347 s against 178 s). The 50–80% target is still not met.
- **Speed fixes after round 2:** a repair now lists every problem it can already see, one item per check, without the consequences of a broken log (tasks defects needed four rounds for one shared observation). A line labelled `R5, HTTP:` proves one requirement and HTTP, EXIT or BOUNDARY together. Other pairs, two requirements and anything with DESKTOP, MOBILE, CONSOLE, NETWORK or OVERFLOW still need their own lines, and the two rows must claim the same status. A shell probe can redirect its output into the run as `logFile`, which Proof copies to proof-log.txt and binds like `log`. Passing checks on their labelled lines can be listed in `pass` with one shared `action`. On three round 2 runs the typed observations shrank from 4,134–4,973 to 325–860 characters with `logFile`, or to 2,911 for a browser run that still pastes `log`. None of this has been measured in a session yet.
- **Rounds 3 and 4 (Claude, Proof only, 6 sessions):** every planted defect found again and tasks clean gets PASS. The speed fixes did not change the picture: tasks, hours and booking defects took 297 s in round 3 against 317 s in round 2 and 119 s for control, and booking alone varied from 125 s to 196 s. Most of the time is the probe script, the brief and the report, not retyped evidence. Reaching 50–80% on tasks with 13 or more requirements needs a different structure, not more small fixes.
- **Open weakness:** a probe that forgets the DESKTOP, MOBILE or CONSOLE line leaves them INCOMPLETE even when every requirement line names both contexts. On correct work that would cost a PASS.
- **Weaker model (Claude Haiku 5.5, 8 sessions on the defects variants):** Proof and control again found 17 of 17 each. Proof took 704 s against 288 s (+144%). Asked explicitly to verify, the weaker model does not miss these defects either.
- **Self-check in the same session (Haiku 5.5, [eval/self](../eval/self/README.md)):** six of six self-written implementations were already correct, so two defects that pass the agent's own tests were planted in each. Proof found 5 of 12, control 4 of 12, at 905 s against 270 s. Proof gave its first false PASS in the evaluation: a case named in `expect` was not really observed. This is the first set with room to improve: both arms miss combinations (second output format, other write operations, filter plus limit).
- **Fixed after it:** a run can be finished from any directory, and SKILL.md says that a case named in `expect` without an observed value is not PASS. Neither fix has been measured in a session.
- **Shared probe log (9a6b2bd):** a probe's output is pasted once and Proof takes each result from its labelled line. Before it, Claude retyped evidence in pieces and most `actual` values had never been printed by a command.
- **Third cohort (9a6b2bd):** 16/16 correct so far, 0 false PASS, no repairs, no target changes. Every `actual` was really printed by a command on both agents. Claude is complete (10/10). Codex A–D and the harder set on Codex wait for the owner to say when to run them.
- **Speed against control:** Claude +68% (nine cases, without D), Codex +65% (six cases). The target of 50–80% is met on these totals. Single cases range from +26% to +120%. Controls were measured earlier the same day, one run each.
- **Case D** now runs under eval/no-browser.sb. Run sessions with eval/run-session.sh and summarize them with eval/session-times.mjs.

For a low-cost restart, read this file, inspect `git status -sb`, `gh run list -L 3` and `gh release list`, then begin at the first unmet criterion. Do not repeat the technical demo as a substitute for new user evidence.
