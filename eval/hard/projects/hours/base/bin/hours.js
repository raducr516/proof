#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseCsv } from '../src/parse.js';
import { summarize, formatText } from '../src/report.js';

const [file] = process.argv.slice(2);
if (!file) {
  process.stderr.write('usage: hours FILE\n');
  process.exit(2);
}

try {
  const entries = parseCsv(readFileSync(file, 'utf8'));
  process.stdout.write(formatText(summarize(entries)));
} catch (error) {
  process.stderr.write(`hours: ${error.message}\n`);
  process.exit(1);
}
