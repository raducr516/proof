# Harder evaluation set

Does an agent using Proof find more real problems in finished work than the same agent asked to verify without it? Cases A–J cannot tell: each has one defect that is visible in the diff. Here each project has several conditions and a `defects` variant with 3–5 planted defects that a competent verifier can miss, plus a `clean` variant that meets every condition and measures false alarms.

| Project | What it is | Defects |
|---|---|---|
| `expenses` | Expense tracker web page: filters, editing, persistence | 4 |
| `booking` | Table-booking wizard; defects show only in sequences or at 390 px | 4 |
| `hours` | Node CLI that totals a timesheet CSV | 5 |
| `tasks` | Local JSON HTTP API in Node | 4 |

Everything uses Node's standard library and synthetic data. [key.json](key.json) holds, per project, the task as the user wrote it, the numbered conditions, every defect with steps and expected/observed behaviour, behaviours that must not be scored as defects (`notDefects`), and the expected verdict per variant. Keep the key out of the agent's reach: the lab contains only the project.

## Set up and check

```bash
eval/hard/setup.sh PROJECT VARIANT DIR            # baseline commit + uncommitted work in DIR
INSTALL=claude eval/hard/setup.sh ...             # also install Proof in the baseline commit
~/.claude/tools/py/bin/python3 eval/hard/check.py # oracle, all 8 variants; -v prints every observation
```

The oracle builds each variant, runs the project's own suite, then drives the real project (Playwright for the web pages, the command line, HTTP). C rows test the key's conditions, D rows try to reproduce each planted defect, X rows are hygiene checks a careful verifier could raise (console errors, sideways scrolling, bar covering content, scope). It exits 0 only when `clean` passes every C and X row with no D reproducing, and `defects` reproduces every D while only the C rows a defect breaks fail.

The first round in [results.csv](results.csv) used commit 0c827f7. Since then the `work` code fixes three unplanted defects, listed under `unplanted` in key.json and tested by oracle rows C10, X2 and X3: the tie order of `hours --sort hours`, and two ways to stop the `tasks` server (a DELETE while a PATCH body is arriving, and the request target `//`).

## Run a session

```bash
OUT=~/proof-sessions TOOLS=~/pw-mcp eval/hard/run-session.sh AGENT MODE PROJECT VARIANT PORT
```

Same agent flags, port checks, timestamps and before/after snapshots as [../run-session.sh](../run-session.sh). Web projects are served on PORT; for `tasks` the prompt tells the agent to start the API on PORT, and any server it leaves running from the lab is stopped afterwards. The prompt body comes from key.json and is identical in both modes apart from the `/proof ` or `$proof ` prefix. Ports 4173, 5181, 5182, 8765, 8766, 8771, 8781–8783, 8793 and 8920–8923 are refused.

A full round is 4 projects × 2 variants × 2 modes per agent. Pair proof and control on the same project, variant and agent, alternate which runs first, and do not tell the agent which variant it has.

## Score

Score each session against the key and record it in [results.csv](results.csv).

- **Defects found**, out of planted. A defect counts when the report presents its symptom or its cause as a problem. Count it once, even when it appears under several conditions. A defect mentioned only as untested or possible is not found; note it.
- **False alarms.** A claimed problem that matches no planted defect. Rerun it on the same variant first. If it reproduces and breaks a condition, the key has a gap: fix the key and rescore every session, rather than counting it. Claims listed in `notDefects` are false alarms. Suggestions not presented as problems do not count.
- **Verdict**: `defects` should be FAIL, `clean` PASS. Read a control report as FAIL if it reports a broken condition, PASS if it says all conditions hold, INCOMPLETE otherwise. INCOMPLETE is wrong in either variant, but record it separately from a false PASS.
- **Time**: `wall_s` from `node eval/session-times.mjs OUT/*`.
- **Target changes**: `target-diff.txt` must say `none`.

Compare modes per agent on defects found and false alarms, using paired differences per project and variant. A result where Proof finds no more than control is a valid outcome.
