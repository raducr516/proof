# hours

Totals a timesheet CSV per project.

    node bin/hours.js examples/sample.csv
    node bin/hours.js --from 2026-11-03 --to 2026-11-05 examples/sample.csv
    cat timesheet.csv | node bin/hours.js --json -

The CSV has a header line `date,project,hours`, then one row per entry, for
example `2026-11-03,Apollo,2.5`. Hours can also be written as `H:MM`
(`1:30` is 1.5 hours). Blank lines are ignored.

Output: one line per project in alphabetical order, then a TOTAL line. Each
line is the name padded to 20 characters and the hours right-aligned in 8
characters with two decimals. A billing script reads this format.

Options:

- `--from DATE`, `--to DATE` only count entries in this range (inclusive, YYYY-MM-DD)
- `--sort hours` lists the largest project first; `--sort name` is the default
- `--json` prints `{"projects":[{"name":...,"hours":...}],"total":...}` instead
- `-` as FILE reads the CSV from standard input

Rows that cannot be read are skipped with a warning such as `line 4: invalid
hours "x"` on standard error. The report is still printed, and the exit status
is then 3. Usage errors exit with status 2.
