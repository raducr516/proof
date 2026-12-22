# pantry

Keeps track of what is in the kitchen cupboard. Every purchase is its own batch, with its own number and expiry date.

```
node pantry.js add <name> <quantity> <unit> [--expires YYYY-MM-DD]
node pantry.js list
```

Data is kept in `pantry.json` in the current folder. Set `PANTRY_FILE` to use another file:

```
PANTRY_FILE=data/sample.json node pantry.js list
```

- `src/commands.js`: the commands
- `src/format.js`: how lines are printed
- `src/store.js`: reading and writing the data file

Run the tests with `npm test`.
