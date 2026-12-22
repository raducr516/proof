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
