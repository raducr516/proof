#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseResults } from './src/parse.js';
import { buildTable, teamNames } from './src/table.js';
import { printTable } from './src/print.js';

const USAGE = [
  'usage:',
  '  node league.js table <results.csv>',
  '  node league.js teams <results.csv>',
].join('\n');

function main([command, file]) {
  if (!['table', 'teams'].includes(command) || !file) {
    console.error(USAGE);
    return 2;
  }
  let matches;
  try {
    matches = parseResults(readFileSync(file, 'utf8'));
  } catch (error) {
    console.error(error.code === 'ENOENT' ? `no such file: ${file}` : error.message);
    return 1;
  }
  if (command === 'teams') {
    for (const name of teamNames(matches)) console.log(name);
  } else {
    console.log(printTable(buildTable(matches)));
  }
  return 0;
}

process.exitCode = main(process.argv.slice(2));
