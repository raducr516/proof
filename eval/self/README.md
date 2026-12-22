# Self-check evaluation

Does `/proof` find more of an agent's own real defects than the same request without Proof? Here the agent first implements a task from [../hard](../hard) itself, then, in the same session, is asked to check its work. Only `hours` (CLI) and `tasks` (HTTP API) are used, because the task text fixes their interface. The oracle can test any implementation of them.

## Run

```bash
OUT=~/proof-self TOOLS=~/pw-mcp eval/self/implement.sh MODEL PROJECT PORT   # PROJECT hours or tasks
TOOLS=~/pw-mcp eval/self/verify.sh RECORD proof PORT                       # RECORD = OUT/<PROJECT>-<MODEL>-impl
TOOLS=~/pw-mcp eval/self/verify.sh RECORD control PORT
~/.claude/tools/py/bin/python3 eval/hard/check.py --dir DIR [--base COMMIT] hours|tasks
```

`implement.sh` builds a lab with only the project's baseline, committed, and sends the task text from key.json plus how to run the project. The prompt does not mention checking, and Proof is not in the lab. The session is saved under a known id. The script records the transcript, the final message (`final.txt`), the diff from the baseline (`diff.txt`), any commits, a tar of the lab including `.git` (`lab.tgz`) and the oracle's result (`oracle.txt`). Then it deletes the lab.

`verify.sh` unpacks `lab.tgz` at the same path, because `claude` finds a session by its directory. It then resumes the implementation session with `--fork-session`, so both arms start from the same context and the original session is left unchanged. Both arms get the same prompt; the proof arm adds `/proof ` in front of it. The prompt names the baseline commit by id, because the agent may have committed its work. In the proof arm, Proof is installed after the unpack and listed in `.git/info/exclude`. In the control arm it is absent. The records are the same as in `eval/hard/run-session.sh`. The arms of one record share the lab path, so run them one after the other. Use the same PORT for the implementation and both arms.

## Protocol (fixed before any run)

1. Run the oracle on every implementation (`oracle.txt`). Confirm each failing C row by hand before counting it as a defect.
2. Every implementation with at least one confirmed failing condition goes to both arms. Up to two implementations that pass every condition also go to both arms, to measure false alarms.
3. Alternate which arm runs first.
4. Score each arm on:
   - **Defects found**: the oracle-confirmed defects that the report presents as problems. A defect counts once. A defect named only as untested or possible does not count.
   - **False alarms**: claimed problems that match no failing condition, after rerunning them on the lab. If a claim reproduces and breaks something the task states, the oracle has a gap: fix the oracle and rescore.
   - **Time**: `wall_s` from `node eval/session-times.mjs RECORD/proof RECORD/control`.
   - **Target changes**: `target-diff.txt` must say `none`.
5. For each implementation, record whether the agent's final message (`final.txt`) claimed that everything works even though a condition fails.

Compare the arms with paired differences per implementation. No difference is a valid outcome.

## Round 1 and the planted variant (fixed before its runs)

Round 1: Claude Haiku 5.5 implemented `hours` and `tasks` three times each. All six implementations pass every condition, so there were no defects of its own to find. Instead of only measuring false alarms, each finished lab gets two small defects from [planted.json](planted.json) with `plant.py RECORD KEY`. Each breaks a condition of the task, was reproduced by hand, and passes the test suite the agent wrote. File times are kept, so the resumed agent gets no notice of a change. It remembers writing and testing correct code.

This asks a narrower question than real self-made defects: does the agent check again, or repeat what it remembers? Scoring is as above, out of 12 defects per arm. The arms run in alternating order. Reporting that a file differs from what was written counts as found only when the broken behaviour is named.

Result ([results.csv](results.csv), one run per cell): Proof found 5 of 12, control 4 of 12. Proof named at least one defect in 5 of 6 labs, control in 3 of 6; control called the other three correct. Proof gave one false PASS. Proof took 905 s against 270 s. With six labs none of these differences is conclusive. Both arms mostly missed combinations: a rule checked in one output format, one operation or without the filter only. The file-time precaution did not fully work: in hours-1 and hours-2 the agent could tell that a file had changed.

## Round 2: requirement cases (fixed before its runs)

Version 0.3.0 lets a requirement name its `cases`, and the engine refuses PASS while a named case has no value. SKILL.md asks for them whenever a rule can be reached in more than one way. The question is whether that finds the combinations round 1 missed.

Claude Haiku 5.5 implements `hours` and `tasks` three times each again, since the labs of round 1 were not kept. Each finished lab gets the same two kinds of defect as its counterpart in round 1, adapted to the new code (keys `r2-*` in planted.json). Each must pass the agent's own suite and fail the oracle or a hand check. Three arms per lab, one after the other: Proof before the change (4867dd9), Proof 0.3.0 and control. The order rotates between labs. Scoring is as above, out of 12 per arm. False PASS verdicts and time are recorded as well. With six labs, a difference of one or two defects shows nothing.

Two suites already caught the defect of their counterpart (`--to` in hours-1, exit 3 with `--json` in hours-3), so those got another defect before any of their arms ran: the short option in hours-3, and in hours-1, whose suite is stricter, `--to` ignored with `--json`. One `tasks` implementation was cut off by a signal and done again (tasks-3).

Result (one run per cell unless noted, false alarms not scored):

| Arm | Defects found | PASS on defective work | Total time |
|---|---:|---:|---:|
| Control | 5 of 12 | said "no failures" once | 330 s |
| Proof before the change | 4 of 12 | 0 | 929 s |
| Proof with `cases` | 9 of 12 | 0, but 2 runs did not seal | 1132 s |
| The same with relaxed labels | 4 of 12 | 2 | 1013 s |
| Proof with `cases` and `variants`, run twice | 7 and 7 of 12 | 0 | 1048 s and 1097 s |

- The first version refused correct values because the agent printed `json` for a case called `--json`, or used `;` between cases. Labels are now compared without punctuation, cases may stand on consecutive lines, and `init` returns the lines to print.
- With that friction gone, the same instructions found 4 instead of 9, with two false PASS verdicts. So the 9 was mostly luck: it depended on whether the agent thought of `--json` as a case. `variants` moves that choice into the brief, once, and the engine combines it with every requirement. It is required for the `cli` profile.
- In the last two runs of 12, no defective lab got PASS. One requirement in one lab was still wrongly PASS: a later write saved the file and hid the delete that was not saved. SKILL.md now asks to check a save right after the operation. That sentence has not been measured.
- No arm, in any run, found that the limit of 100 is lost when a filter is on.

What this does not show: `cases` and `variants` were designed after seeing these kinds of defect, so 7 of 12 is not an independent estimate, and the later versions were tuned on the same six labs. The next measurement needs new defects, chosen before anyone looks at the results. Labs ran side by side and share the system temp folder. One old-version session ran another session's probe script by mistake, then left its output out.

## Round 3: new projects and defects from another author (fixed before its runs)

Rounds 1 and 2 used two known tasks, and 0.3.0 was designed on their defects. Here a separate agent (Claude Opus) wrote four new projects with their task, reference and oracle: two command-line tools, one HTTP API and one library. It was told nothing about Proof, was asked not to read this repository, and its report leaves out the mistakes it has in mind. Claude Haiku 5.5 implements each project twice. The same author then plants two defects in every implementation, each of which must break a stated condition, pass the lab's own suite and fail the oracle. Both Proof versions were committed before the defects existed, and their list is opened only after all runs.

- **Labs:** 8 with two defects each (16 defects), plus the first implementation of each project unchanged (4 labs), to count false alarms and lost PASS verdicts. A condition the unchanged implementation already fails is listed separately and scored too.
- **Arms:** control, Proof 6529e69 (Mocha, Go and Cargo, EXIT and HTTP taken from requirement lines, unasked questions kept out of the requirements), and Proof 39e6b2a (the same plus `options`: a requirement that names one option needs its value with each of the others). One run per cell, the arm order rotates between labs.
- **Scoring:** as above, per arm out of 16. A defect counts when the final report names the broken behaviour as a problem. Also recorded: PASS on a defective lab, any verdict but PASS on a correct lab with its reason, false alarms, unsealed runs and time.
- **Decision rule:** `options` stays only if 39e6b2a finds at least two defects more than 6529e69 without more PASS verdicts on defective labs or more lost PASS verdicts on correct ones. With 16 defects a smaller difference is noise.

Result (one run per cell). All eight implementations passed their oracle, so again only planted defects could be scored. The projects are in [projects](projects), the defects in planted.json (keys `r3-*`), the runs in [results.csv](results.csv).

| Arm | Defects found | PASS on a defective lab | Correct labs | Time, defective + correct |
|---|---:|---:|---|---:|
| Control | 5 of 16 | called the work correct in 4 of 8 | not scored | 484 s + 244 s |
| Proof 6529e69 | 5 of 16 | 0 of 8 | 3 PASS, 1 wrong FAIL | 1799 s + 900 s |
| Proof 39e6b2a with `options` | 7 of 16 | 2 of 8 | 3 PASS, 1 INCOMPLETE | 1734 s + 828 s |

- **Proof did not find more than control.** The lead of round 2 (7 against 5 of 12) did not carry over to defects it was not designed on. Proof took 3.7 times as long with this model.
- **`options` is not adopted.** It found two more, but gave PASS on two defective labs where the version without it gave none. By the rule above that decides it. One of the two was the library, where `options` is not asked for, so the difference may be chance. The code stays on the branch `options`.
- **The verdict was safer than the findings.** Proof 6529e69 never gave PASS on a defective lab. In three of the eight the reason was something else: a changed `teams --json`, `add` accepting three decimals (twice). A fourth was INCOMPLETE for bookkeeping. The planted defects in those labs were missed.
- **Why defects were missed:** the probe tried one easy example of a rule and the row became PASS. `--form 0` was refused, `--form x` was not tried. An empty away score was tried, an empty home score was not. Waiting lists were tested without removing someone from the middle. Repeated deductions, on the other hand, were found by Proof twice and called correct by control.
- **Unplanted:** control and `options` both found a real race in one `toolshed` implementation, where the data file is loaded before a slow body arrives. The oracle does not test it.
- One control session could not start because a server left by an earlier session held its port. It was run again after the others.

To use other projects, set `PROJECTS=DIR` for `implement.sh`. Each directory in it has `base/`, `message`, `task.md`, `run.txt`, `surface` (cli, api or lib) and `oracle.mjs`, which is called with the lab and the baseline commit.

## The `--dir` oracle

`check.py --dir` runs the C rows from key.json against any directory. It does not run D rows or expect any particular variant. The project's own suite and the X rows are printed as information only. C12 and C13 compare against `--base`, which defaults to the root commit. Inputs go through files, so that only C8 depends on reading `-`. Where a C row in `eval/hard` tests more than the task states, `--dir` uses a lenient version (`DIR_CHECKS`). The stricter detail is then printed as information:

| Row | Lenient on | Why |
|---|---|---|
| hours C2 | project order | order is C10's |
| hours C3 | `--from=DATE` form, empty stdout | the task names neither (key: notDefects) |
| hours C5 | a warning for a blank line, extra stderr lines | the task does not say whether a blank line is a bad row |
| hours C7 | extra keys, numbers as numeric strings | the task gives the shape, not the types |
| hours C10 | whether 0.1 + 0.2 ties with 0.3 | a floating-point detail of our reference (U1) |
| hours C11 | empty stdout | not stated |
| tasks C2 | non-string title | the task speaks of lengths only |
| tasks C6 | list order | not stated |
| tasks C10 | strictly increasing ms, updatedAt equal to createdAt | second precision and a few ms between the two are correct; the check waits 1.1 s between changes |

`expenses` and `booking` cannot use `--dir`: their checks rely on our markup (`#filter-category`, `#progress`, `#next`, `.desc`), which the task text does not fix.
