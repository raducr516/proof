#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseOptions } from './src/options.js';
import { parseResults } from './src/parse.js';
import { buildTable, teamNames } from './src/table.js';
import { printJson, printTable } from './src/print.js';

const USAGE = [
  'usage:',
  '  node league.js table <results.csv> [--until YYYY-MM-DD] [--deduct "Team=N"]...',
  '                       [--form N] [--team NAME] [--json]',
  '  node league.js teams <results.csv>',
].join('\n');

function table(matches, options) {
  let rows = buildTable(matches, options);
  if (options.team !== undefined) {
    const wanted = options.team.toLowerCase();
    rows = rows.filter((row) => row.team.toLowerCase() === wanted);
    if (rows.length === 0) throw new Error(`unknown team: ${options.team}`);
  }
  return options.json ? printJson(rows) : printTable(rows);
}

function main([command, file, ...rest]) {
  if (!['table', 'teams'].includes(command) || !file) {
    console.error(USAGE);
    return 2;
  }
  let options;
  try {
    options = command === 'table' ? parseOptions(rest) : {};
  } catch (error) {
    console.error(error.message);
    return 2;
  }
  try {
    const matches = parseResults(readFileSync(file, 'utf8'));
    console.log(command === 'teams' ? teamNames(matches).join('\n') : table(matches, options));
  } catch (error) {
    console.error(error.code === 'ENOENT' ? `no such file: ${file}` : error.message);
    return 1;
  }
  return 0;
}

process.exitCode = main(process.argv.slice(2));
