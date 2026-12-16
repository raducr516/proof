# Guided setup

Only on explicit request. Translate all prompts into the user's language. Use the host's structured question tool if available, otherwise numbered chat choices. Show at most three questions at once, skip answers already provided and wait for real selections. Keep the creator label separate from the current choice. Use the actual target root for project settings.

1. Run `node "$CLI" config` with the absolute path to this skill's scripts/proof.mjs. Show current preferences.
2. Offer **Use creator recommendations** (standard, PDF on issues, selected sanitized evidence) or **Customize**. With the shortcut skip the three detail questions. For customization show the following choices, with the first choice labeled **Recommended by creator** on each question.

| Question | Recommended by creator | Alternatives |
|---|---|---|
| How thoroughly should I verify? | Standard · all required checks (`standard`) | Deep · add boundary and regression probes (`deep`), Quick · critical checks first (`quick`) |
| When should I generate a PDF in addition to the chat summary? | On FAIL or INCOMPLETE (`issues`) | Every run (`always`), Only on request (`manual`) |
| What should the PDF include? | Relevant screenshots and short sanitized excerpts (`selected`) | Evidence for failed or blocked checks (`issues`), Details for every check (`all`) |

3. Summarize choices and ask where they apply: just this verification, this project, or all my projects. For one run, use `level`, `pdf` and `evidence` in brief.json. For explicit persistence use the selected scope and only the selected keys, for example:

```sh
node "$CLI" config project level=standard pdf=issues evidence=selected
node "$CLI" config global level=deep
```

Verify the effective settings. Priority is one-run flags, brief, project, global, creator. Project settings live under a hash of the canonical root in ~/.proof, outside the target. Never save silence. Save no credentials, test commands, project files or paths in preferences.

Ask further questions only if the answer changes the current task. Examples include which of several flows is critical, whether to check a tablet in addition to desktop and mobile, whether to compare a previous run, or who will read the summary. Do not send anything. User-requested Markdown or HTML exports are additive. No preference suppresses required checks or authorizes editing the project.
