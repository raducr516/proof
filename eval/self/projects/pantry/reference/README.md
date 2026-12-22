# pantry

Keeps track of what is in the kitchen cupboard. Every purchase is its own batch, with its own number and expiry date.

```
node pantry.js add <name> <quantity> <unit> [--expires YYYY-MM-DD]
node pantry.js list
node pantry.js use <name> <quantity> <unit> [--on YYYY-MM-DD] [--dry-run]
node pantry.js history [name]
```

`use` takes from the batch that expires soonest and skips batches that are past their date on the `--on` day (today by default). It takes nothing if there is not enough. Used-up batches stay in the file with quantity 0 and are left out of `list`. `history` shows what was used, latest first.

Data is kept in `pantry.json` in the current folder. Set `PANTRY_FILE` to use another file:

```
PANTRY_FILE=data/sample.json node pantry.js list
```

- `src/commands.js`: the commands
- `src/use.js`: which batches to take from
- `src/parse.js`: checking quantities, dates and names
- `src/format.js`: how lines are printed
- `src/store.js`: reading and writing the data file

Run the tests with `npm test`.
