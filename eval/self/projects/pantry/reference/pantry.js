#!/usr/bin/env node
import { run } from './src/commands.js';

process.exitCode = run(process.argv.slice(2), {
  file: process.env.PANTRY_FILE ?? 'pantry.json',
  out: (line) => process.stdout.write(`${line}\n`),
  err: (line) => process.stderr.write(`${line}\n`),
});
