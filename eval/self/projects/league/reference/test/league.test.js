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

const table = (...options) => spawnSync('node', ['league.js', 'table', 'data/spring.csv', ...options], {
  cwd: root,
  encoding: 'utf8',
});

test('the table is ordered by points, goals for, goal difference', () => {
  assert.equal(table().stdout, [
    'Pos\tTeam\tP\tW\tD\tL\tGF\tGA\tGD\tPts',
    '1\tHarbour\t3\t2\t0\t1\t4\t3\t+1\t6',
    '2\tNorthside\t3\t1\t2\t0\t4\t3\t+1\t5',
    '3\tMill Lane\t3\t1\t1\t1\t8\t5\t+3\t4',
    '4\tOld Town\t3\t0\t1\t2\t1\t6\t-5\t1',
    '',
  ].join('\n'));
});

test('options combine', () => {
  const result = table('--until', '2026-03-14', '--deduct', 'harbour=5', '--form', '2', '--team', 'HARBOUR', '--json');
  assert.deepEqual(JSON.parse(result.stdout), [{
    pos: 2, team: 'Harbour', played: 2, won: 2, drawn: 0, lost: 0,
    goalsFor: 4, goalsAgainst: 2, goalDifference: 2, points: 1, form: 'WW',
  }]);
});

test('unplayed fixtures count for nothing', () => {
  const rows = buildTable(parseResults('header\n2026-04-04,Harbour,Old Town,,'));
  assert.deepEqual(rows.map((row) => [row.pos, row.team, row.played]), [[1, 'Harbour', 0], [1, 'Old Town', 0]]);
  assert.throws(() => parseResults('header\n2026-04-04,Harbour,Old Town,1,'), /line 2: bad score/);
});

test('mistakes in options are reported', () => {
  const cases = [
    [['--until', '2026-02-30'], 2, 'bad date: 2026-02-30\n'],
    [['--form', '0'], 2, 'bad form: 0\n'],
    [['--deduct', 'Old Town=x'], 2, 'bad deduction: Old Town=x\n'],
    [['--team', 'Riverside'], 1, 'unknown team: Riverside\n'],
  ];
  for (const [options, status, message] of cases) {
    const result = table(...options);
    assert.deepEqual([result.status, result.stderr, result.stdout], [status, message, '']);
  }
});
