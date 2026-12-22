# league

Prints the standings of our local football league from a file with results.

```
node league.js table data/spring.csv
node league.js teams data/spring.csv
```

The results file is a CSV with a header line and then one match per line: date, home team, away team, home goals, away goals. A win is worth 3 points and a draw 1. The table is printed with a tab between the columns, so it can be pasted into a spreadsheet.

- `league.js`: the command line
- `src/parse.js`: reads the results file
- `src/table.js`: works out the standings
- `src/print.js`: prints them

Run the tests with `npm test`.
