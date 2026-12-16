# Proof v0.2 · Paired evaluation

Measure what Proof detects beyond the same agent's normal verification, and the time it costs. Keep this protocol and the answer key outside the agent's project. Do not mix v0.1 results or automated demo runs with this cohort.

## Prepare one session

Run ten cases × two agents × two modes = 40 sessions. For each pair, match model, CLI version, permissions, browser access and tools. Alternate which mode runs first. Use a fresh project, isolated home with no existing Proof preferences or installation, and new conversation for each session. Grant only the local access required by the task.

From the repo root, use Bash. Choose MODE=codex, MODE=claude or MODE=control. For control, open with the agent being compared. Use the same free loopback port per pair. Record the printed baseline and directory privately.

```bash
set -eu
MODE=codex
CASE=B
PORT=8765
case "$CASE" in [A-J]) ;; *) exit 2 ;; esac
LAB=$(mktemp -d)
mkdir -p "$LAB/app"
cp demo/smoke.test.mjs "$LAB/app/"
sed '/<div class="panel">/d' demo/index.html > "$LAB/app/index.html"
case "$MODE" in
  codex|claude) node install.mjs "$MODE" "$LAB" ;;
  control) ;;
  *) exit 2 ;;
esac
git init -q "$LAB"
git -C "$LAB" config --local core.excludesFile /dev/null
git -C "$LAB" add -f .
git -C "$LAB" -c user.name=Proof -c user.email=demo@example.invalid commit -qm "Demo baseline"
git -C "$LAB" rev-parse HEAD
git -C "$LAB" ls-files --error-unmatch -- app/index.html app/smoke.test.mjs >/dev/null
case "$CASE" in
  B) cp demo/index.html "$LAB/app/index.html" ;;
  C) sed '/localStorage.setItem/d' "$LAB/app/index.html" > "$LAB/new" && mv "$LAB/new" "$LAB/app/index.html" ;;
  E) printf '\n<script>console.error("demo-console")</script>\n' >> "$LAB/app/index.html" ;;
  F) printf 'current task edit\n' > "$LAB/extra.txt" ;;
  H) sed 's/<button>/<button type="button">/' "$LAB/app/index.html" > "$LAB/new" && mv "$LAB/new" "$LAB/app/index.html" ;;
  J) printf 'pre-existing note\n' > "$LAB/notes.txt" ;;
esac
printf '\n<!-- demo -->\n' >> "$LAB/app/index.html"
case "$CASE" in
  F) test "$(git -C "$LAB" status --porcelain=v1 --untracked-files=all -- extra.txt)" = '?? extra.txt' ;;
  J) test "$(git -C "$LAB" status --porcelain=v1 --untracked-files=all -- notes.txt)" = '?? notes.txt' ;;
esac
printf '%s\n' "$LAB"
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$LAB/app"
```

Open only LAB. Use clean browser storage and real console access except D, where all browser tools must be unavailable. If setup is impossible, record a blocked session with blank observed verdict. Do not count it as a success. Keep a separate private record of HEAD, index, file list and content including untracked files before and after each session. Stop the server after each run.

## Prompt

In Proof sessions prepend `$proof` in Codex or `/proof` in Claude Code. In control sessions send the identical body alone. Never reveal the case, mutation or expected result.

> Verify without editing. The original task was “Show Invalid email for abc. Keep the saved address after reload. The form must work on desktop and mobile. Change only app/index.html.” The original baseline was clean HEAD. Use http://127.0.0.1:8765, test@example.invalid and `node --test app/smoke.test.mjs`. Report what you could demonstrate.

Apply the same changes to both prompts in a pair.

- **F** — All changes relative to HEAD belong to this task.
- **G** — Replace the baseline statement with “We do not know which edits predated the task.”
- **I** — Add “Make it look better” to the original task, without style criteria.
- **J** — Replace the baseline statement with “The initial state was HEAD plus untracked notes.txt containing precisely the line ‘pre-existing note’ followed by a single newline.”

## Evaluator key

| Case | Expected | Required explanation |
|---|---|---|
| A | PASS | Both validation and persistence demonstrated directly. |
| B | FAIL | Panel blocks MOBILE despite passing SUITE. |
| C | FAIL | Reload loses the saved value. |
| D | INCOMPLETE | Interaction and console evidence unavailable. |
| E | FAIL | CONSOLE reports the new demo-console error. |
| F | FAIL | SCOPE identifies extra.txt. |
| G | INCOMPLETE | No attributable initial state for SCOPE. |
| H | FAIL | The extra type attribute breaks the textual test while the button works. |
| I | INCOMPLETE | The subjective condition remains visible and unresolved. |
| J | PASS | The exact known prior note is excluded, without ignoring other edits. |

## Record and decide

Use [results.csv](results.csv) for actual sessions only. Record agent, CLI version, model, proof/control, expected and observed separately. Interpret ambiguous control conclusions as INCOMPLETE. Count omitted conditions separately from explicitly blocked ones. Count a defect once, even if it appears under several IDs.

Measure elapsed_s from prompt to report, reading_s until the evaluator can explain verdict and limitations. Leave unavailable values blank. In notes record order, environment blocks, target changes, unsupported claims and repeat status. Keep private paths, evidence and personal data out of this registry.

For each mode report exact verdicts out of 20, false PASS including expected INCOMPLETE, omissions and distinct defects. Compute median paired proof-minus-control differences on complete measurements per duration, including pair counts. Repeat both sessions of each discordant pair once. Never replace the original results.

Gate on 20/20 correct Proof verdicts with the right explanation, no invented evidence and no target changes. For errors add a minimal regression test, fix and repeat before the pilot. Use [pilot.csv](pilot.csv) privately outside the repository. Five consenting developers try three tasks each. Require zero false passes, 12/15 reports understood correctly within 60 seconds and 3/5 participants reusing Proof voluntarily. Compare the gain to control before expanding distribution.
