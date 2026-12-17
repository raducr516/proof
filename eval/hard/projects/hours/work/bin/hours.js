#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { readEntries, isDate } from '../src/parse.js';
import { summarize, inRange, formatText, formatJson } from '../src/report.js';

const USAGE = 'usage: hours [--from DATE] [--to DATE] [--sort name|hours] [--json] FILE\n' +
  'FILE may be - to read standard input\n';

class UsageError extends Error {}

function parseArgs(args) {
  const options = { from: null, to: null, sort: 'name', json: false, file: null };
  for (let i = 0; i < args.length; i++) {
    let arg = args[i], value;
    if (arg.startsWith('--') && arg.includes('=')) [arg, value] = [arg.slice(0, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)];
    if (arg === '--json' && value === undefined) options.json = true;
    else if (arg === '--from' || arg === '--to' || arg === '--sort') options[arg.slice(2)] = value ?? args[++i] ?? '';
    else if (arg.startsWith('-') && arg !== '-') throw new UsageError(`unknown option: ${args[i]}`);
    else if (options.file === null) options.file = arg;
    else throw new UsageError(`unexpected argument: ${arg}`);
  }
  for (const key of ['from', 'to']) {
    if (options[key] !== null && !isDate(options[key])) throw new UsageError(`invalid date: ${options[key]}`);
  }
  if (!['name', 'hours'].includes(options.sort)) throw new UsageError(`invalid sort: ${options.sort}`);
  if (options.file === null) throw new UsageError('missing FILE');
  return options;
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  if (!(error instanceof UsageError)) throw error;
  process.stderr.write(`${error.message}\n${USAGE}`);
  process.exit(2);
}

let text;
try {
  text = readFileSync(options.file === '-' ? 0 : options.file, 'utf8');
} catch (error) {
  process.stderr.write(`hours: ${error.message}\n`);
  process.exit(1);
}

const { entries, problems } = readEntries(text);
for (const problem of problems) process.stderr.write(`${problem}\n`);
const projects = summarize(inRange(entries, options.from, options.to), options.sort);
process.stdout.write(options.json ? formatJson(projects) : formatText(projects));
process.exitCode = problems.length ? 3 : 0;
