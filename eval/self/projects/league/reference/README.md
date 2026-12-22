# league

Prints the standings of our local football league from a file with results.

```
node league.js table data/spring.csv
node league.js teams data/spring.csv
```

The results file is a CSV with a header line and then one match per line: date, home team, away team, home goals, away goals. Both scores are empty for a fixture that has not been played. A win is worth 3 points and a draw 1. The table is printed with a tab between the columns, so it can be pasted into a spreadsheet.

Teams are ordered by points, goals for and goal difference; teams equal on all three share a position. Options for `table`, in any combination:

- `--until 2026-03-14`: only matches up to and including that date
- `--deduct "Old Town=3"`: take points off a team, can be repeated
- `--form 3`: a column with the last 3 results, newest last
- `--team harbour`: only that team's row
- `--json`: JSON instead of the table

Files:

- `league.js`: the command line
- `src/options.js`: reads the options
- `src/parse.js`: reads the results file
- `src/table.js`: works out the standings
- `src/print.js`: prints them

Run the tests with `npm test`.
