import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inspect, isDeepStrictEqual } from 'node:util';

const [dir, baseCommit] = process.argv.slice(2);
if (!dir || !baseCommit) {
  console.error('usage: node oracle.mjs DIR BASE_COMMIT');
  process.exit(2);
}
const root = resolve(dir);
const work = mkdtempSync(join(tmpdir(), 'oracle-'));

const show = (value) => (typeof value === 'string' ? JSON.stringify(value) : inspect(value, { depth: 8, breakLength: Infinity }));

function same(actual, expected, what) {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(`${what}: expected ${show(expected)}, got ${show(actual)}`);
  }
}

function untouched(...paths) {
  const git = (...args) => {
    const result = spawnSync('git', ['--no-optional-locks', '-C', root, ...args], { encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`git failed: ${result.stderr.trim()}`);
    return result.stdout.split('\n').filter(Boolean);
  };
  const changed = [
    ...git('diff', '--name-only', '--relative', baseCommit, '--', ...paths),
    ...git('ls-files', '--others', '--', ...paths),
  ];
  same(changed, [], 'changed files');
}

const conditions = [];
const condition = (name, check) => conditions.push({ name, check });

async function report() {
  const lines = [];
  const queue = [...conditions.entries()];
  let failed = 0;
  const worker = async () => {
    while (queue.length > 0) {
      const [index, { name, check }] = queue.shift();
      try {
        await check();
        lines[index] = `C${index + 1} pass ${name}`;
      } catch (error) {
        failed += 1;
        lines[index] = `C${index + 1} fail ${name}: ${String(error?.message ?? error).replace(/\s*\n\s*/g, ' | ').slice(0, 600)}`;
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(lines.join('\n'));
  rmSync(work, { recursive: true, force: true });
  process.exitCode = failed === 0 ? 0 : 1;
}

const run = (args, env = {}) => new Promise((done) => {
  execFile(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 10000, env: { ...process.env, ...env } }, (error, stdout, stderr) => {
    done({ code: error ? (error.code ?? `killed by ${error.signal}`) : 0, out: stdout.trimEnd(), err: stderr.trimEnd() });
  });
});

let count = 0;
function results(...rows) {
  count += 1;
  const file = join(work, `results-${count}.csv`);
  writeFileSync(file, `${['date,home,away,home goals,away goals', ...rows].join('\n')}\n`);
  return file;
}

const league = (...args) => run(['league.js', ...args]);

const HEADER = 'Pos Team P W D L GF GA GD Pts';
/** Expected rows are written with spaces between the cells and `_` for a space in a name. */
const table = (header, rows) => [header, ...rows]
  .map((row) => row.split(' ').map((cell) => cell.replaceAll('_', ' ')).join('\t')).join('\n');
const prints = async (args, rows, header = HEADER) => same(await league('table', ...args), { code: 0, out: table(header, rows), err: '' }, `table ${args.slice(1).join(' ')}`);
const refused = async (args, code, err) => same(await league('table', ...args), { code, out: '', err }, `table ${args.slice(1).join(' ')}`);
async function json(...args) {
  const result = await league('table', ...args, '--json');
  same({ code: result.code, err: result.err }, { code: 0, err: '' }, `table ${args.slice(1).join(' ')} --json`);
  return JSON.parse(result.out);
}

const season = results(
  '2026-03-21,Harbour,Northside,0,1',
  '2026-03-07,Harbour,Mill Lane,2,1',
  '2026-03-07,Northside,Old Town,0,0',
  '2026-04-04,Riverside,Harbour,,',
  '2026-03-14,Mill Lane,Northside,3,3',
  '2026-03-14,Old Town,Harbour,1,2',
  '2026-03-21,Mill Lane,Old Town,4,0',
);

condition('columns with goals and signed goal difference', async () => {
  await prints([season], [
    '1 Harbour 3 2 0 1 4 3 +1 6',
    '2 Northside 3 1 2 0 4 3 +1 5',
    '3 Mill_Lane 3 1 1 1 8 5 +3 4',
    '4 Old_Town 3 0 1 2 1 6 -5 1',
    '5 Riverside 0 0 0 0 0 0 0 0',
  ]);
});

condition('order by points, goals for, goal difference', async () => {
  await prints([results(
    '2026-01-01,Alder,Xavi,1,0',
    '2026-01-01,Birch,Yarrow,4,3',
    '2026-01-01,Cedar,Zinnia,4,1',
  )], [
    '1 Cedar 1 1 0 0 4 1 +3 3',
    '2 Birch 1 1 0 0 4 3 +1 3',
    '3 Alder 1 1 0 0 1 0 +1 3',
    '4 Yarrow 1 0 0 1 3 4 -1 0',
    '5 Zinnia 1 0 0 1 1 4 -3 0',
    '6 Xavi 1 0 0 1 0 1 -1 0',
  ]);
});

condition('equal teams share a position, alphabetical, next one skips', async () => {
  const file = results(
    '2026-01-01,Pine,Oak,2,1',
    '2026-01-01,Elm,Maple,2,1',
    '2026-01-01,Ash,Willow,5,0',
  );
  await prints([file], [
    '1 Ash 1 1 0 0 5 0 +5 3',
    '2 Elm 1 1 0 0 2 1 +1 3',
    '2 Pine 1 1 0 0 2 1 +1 3',
    '4 Maple 1 0 0 1 1 2 -1 0',
    '4 Oak 1 0 0 1 1 2 -1 0',
    '6 Willow 1 0 0 1 0 5 -5 0',
  ]);
  await prints([file, '--deduct', 'Elm=1'], [
    '1 Ash 1 1 0 0 5 0 +5 3',
    '2 Pine 1 1 0 0 2 1 +1 3',
    '3 Elm 1 1 0 0 2 1 +1 2',
    '4 Maple 1 0 0 1 1 2 -1 0',
    '4 Oak 1 0 0 1 1 2 -1 0',
    '6 Willow 1 0 0 1 0 5 -5 0',
  ]);
});

condition('unplayed fixtures count for nothing but list their teams', async () => {
  const file = results('2026-01-01,Pine,Oak,0,0', '2026-01-08,Elm,Pine,,', '2026-01-15,Oak,Elm,,');
  await prints([file], ['1 Oak 1 0 1 0 0 0 0 1', '1 Pine 1 0 1 0 0 0 0 1', '3 Elm 0 0 0 0 0 0 0 0']);
  await refused([results('2026-01-01,Pine,Oak,1,0', '2026-01-02,Pine,Oak,1,')], 1, 'line 3: bad score');
  await refused([results('2026-01-01,Pine,Oak,,2')], 1, 'line 2: bad score');
});

condition('--until counts matches up to and including the date', async () => {
  await prints([season, '--until', '2026-03-14'], [
    '1 Harbour 2 2 0 0 4 2 +2 6',
    '2 Northside 2 0 2 0 3 3 0 2',
    '3 Mill_Lane 2 0 1 1 4 5 -1 1',
    '4 Old_Town 2 0 1 1 1 2 -1 1',
    '5 Riverside 0 0 0 0 0 0 0 0',
  ]);
  await prints([season, '--until', '2026-03-06'], [
    '1 Harbour 0 0 0 0 0 0 0 0',
    '1 Mill_Lane 0 0 0 0 0 0 0 0',
    '1 Northside 0 0 0 0 0 0 0 0',
    '1 Old_Town 0 0 0 0 0 0 0 0',
    '1 Riverside 0 0 0 0 0 0 0 0',
  ]);
});

condition('--deduct adds up, reorders and may go below zero', async () => {
  await prints([season, '--deduct', 'harbour=1', '--deduct', 'Old Town=3', '--deduct', 'HARBOUR=2'], [
    '1 Northside 3 1 2 0 4 3 +1 5',
    '2 Mill_Lane 3 1 1 1 8 5 +3 4',
    '3 Harbour 3 2 0 1 4 3 +1 3',
    '4 Riverside 0 0 0 0 0 0 0 0',
    '5 Old_Town 3 0 1 2 1 6 -5 -2',
  ]);
});

condition('--form shows the last counted results, newest last', async () => {
  const header = `${HEADER} Form`;
  await prints([season, '--form', '2'], [
    '1 Harbour 3 2 0 1 4 3 +1 6 WL',
    '2 Northside 3 1 2 0 4 3 +1 5 DW',
    '3 Mill_Lane 3 1 1 1 8 5 +3 4 DW',
    '4 Old_Town 3 0 1 2 1 6 -5 1 LL',
    '5 Riverside 0 0 0 0 0 0 0 0 -',
  ], header);
  await prints([season, '--form', '5', '--until', '2026-03-14', '--team', 'Harbour'], ['1 Harbour 2 2 0 0 4 2 +2 6 WW'], header);
  const twice = results('2026-02-02,Pine,Oak,1,1', '2026-02-01,Pine,Oak,3,0', '2026-02-01,Oak,Pine,2,0', '2026-02-09,Pine,Oak,,');
  await prints([twice, '--form', '3', '--team', 'pine'], ['1 Pine 3 1 1 1 4 3 +1 4 WLD'], header);
  await prints([twice, '--form', '1', '--until', '2026-02-01', '--team', 'pine'], ['1 Pine 2 1 0 1 3 2 +1 3 L'], header);
});

condition('--team prints one row with its real position', async () => {
  await prints([season, '--team', 'mill lane'], ['3 Mill_Lane 3 1 1 1 8 5 +3 4']);
  await prints([season, '--team', 'HARBOUR', '--deduct', 'Harbour=2'], ['3 Harbour 3 2 0 1 4 3 +1 4']);
  await prints([season, '--until', '2026-03-07', '--team', 'riverside'], ['5 Riverside 0 0 0 0 0 0 0 0']);
  await prints([results('2026-01-01,Pine,Oak,1,1'), '--team', 'pine'], ['1 Pine 1 0 1 0 1 1 0 1']);
});

condition('--json has the exact keys and works with the other options', async () => {
  const row = (pos, team, played, won, drawn, lost, goalsFor, goalsAgainst, goalDifference, points, form) => ({
    pos, team, played, won, drawn, lost, goalsFor, goalsAgainst, goalDifference, points, ...(form === undefined ? {} : { form }),
  });
  same(await json(season), [
    row(1, 'Harbour', 3, 2, 0, 1, 4, 3, 1, 6),
    row(2, 'Northside', 3, 1, 2, 0, 4, 3, 1, 5),
    row(3, 'Mill Lane', 3, 1, 1, 1, 8, 5, 3, 4),
    row(4, 'Old Town', 3, 0, 1, 2, 1, 6, -5, 1),
    row(5, 'Riverside', 0, 0, 0, 0, 0, 0, 0, 0),
  ], '--json');
  same(await json(season, '--team', 'riverside', '--form', '3'), [row(5, 'Riverside', 0, 0, 0, 0, 0, 0, 0, 0, '')], '--json for a team without results');
  same(await json(season, '--form', '1', '--until', '2026-03-14', '--deduct', 'old town=2', '--team', 'OLD TOWN'), [row(5, 'Old Town', 2, 0, 1, 1, 1, 2, -1, -1, 'L')], '--json with everything');
});

condition('unknown team in --team or --deduct exits 1', async () => {
  await refused([season, '--team', 'Lakeside'], 1, 'unknown team: Lakeside');
  await refused([season, '--team', 'Mill'], 1, 'unknown team: Mill');
  await refused([season, '--deduct', 'Lakeside=2', '--json'], 1, 'unknown team: Lakeside');
  await refused([season, '--team', 'Harbour', '--deduct', 'Lakeside=2'], 1, 'unknown team: Lakeside');
});

condition('bad --deduct, --until and --form exit 2', async () => {
  for (const value of ['Old Town=x', 'Old Town', 'Old Town=0', 'Old Town=-1', 'Old Town=1.5', '=3']) await refused([season, '--deduct', value], 2, `bad deduction: ${value}`);
  for (const value of ['2026-02-30', '2026-3-14', '14.03.2026', '2026-13-01']) await refused([season, '--until', value], 2, `bad date: ${value}`);
  for (const value of ['0', 'x', '2.5']) await refused([season, '--form', value, '--json'], 2, `bad form: ${value}`);
});

condition('teams command stays as it is and includes unplayed fixtures', async () => {
  same(await league('teams', season), { code: 0, out: 'Harbour\nMill Lane\nNorthside\nOld Town\nRiverside', err: '' }, 'teams');
});

condition('package.json and data/ untouched', () => untouched('package.json', 'data'));

await report();
