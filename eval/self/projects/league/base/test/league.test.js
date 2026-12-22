import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseResults } from '../src/parse.js';
import { buildTable } from '../src/table.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const spring = readFileSync(`${root}/data/spring.csv`, 'utf8');

test('points come from wins and draws', () => {
  const rows = buildTable(parseResults(spring));
  const points = Object.fromEntries(rows.map((row) => [row.team, row.points]));
  assert.deepEqual(points, { Harbour: 6, Northside: 5, 'Mill Lane': 4, 'Old Town': 1 });
});

test('a line with a missing field is reported with its number', () => {
  assert.throws(() => parseResults('header\n2026-03-07,Harbour,2,1'), /^Error: line 2: expected 5 fields$/);
});

test('a score that is not a number is reported', () => {
  assert.throws(() => parseResults('header\n2026-03-07,Harbour,Old Town,x,1'), /line 2: bad score/);
});

test('teams lists the names in alphabetical order', () => {
  const result = spawnSync('node', ['league.js', 'teams', 'data/spring.csv'], { cwd: root, encoding: 'utf8' });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, 'Harbour\nMill Lane\nNorthside\nOld Town\n');
});
