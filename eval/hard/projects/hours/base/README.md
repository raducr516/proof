# hours

Totals a timesheet CSV per project.

    node bin/hours.js examples/sample.csv

The CSV has a header line `date,project,hours`, then one row per entry, for
example `2026-11-03,Apollo,2.5`. Blank lines are ignored.

Output: one line per project in alphabetical order, then a TOTAL line. Each
line is the name padded to 20 characters and the hours right-aligned in 8
characters with two decimals. A billing script reads this format.
