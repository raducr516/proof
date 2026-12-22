import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
/** A pantry with its own data file; `items` are [name, qty, unit, expires]. */
function pantry(items, extra = {}) {
  count += 1;
  const file = join(work, `pantry-${count}.json`);
  if (items) {
    const data = {
      items: items.map(([name, qty, unit, expires = null], index) => ({ id: index + 1, name, qty, unit, expires })),
      ...extra,
    };
    writeFileSync(file, JSON.stringify(data));
  }
  const call = (...args) => run(['pantry.js', ...args], { PANTRY_FILE: file });
  call.raw = () => (existsSync(file) ? readFileSync(file, 'utf8') : null);
  call.data = () => JSON.parse(readFileSync(file, 'utf8'));
  call.qtys = () => call.data().items.map((item) => item.qty);
  return call;
}

const lines = (...parts) => parts.join('\n');
const ok = (result, out, what) => same(result, { code: 0, out, err: '' }, what);
async function refused(call, args, code, err) {
  const before = call.raw();
  same(await call(...args), { code, out: '', err }, args.join(' '));
  same(call.raw(), before, `data file after ${args.join(' ')}`);
}

const flour = [
  ['Flour', 2, 'kg', '2027-03-01'],
  ['Flour', 1.5, 'kg', '2027-01-15'],
  ['Flour', 4, 'kg'],
  ['Rice', 5, 'kg'],
];

condition('use matches the name without case or outer spaces', async () => {
  const call = pantry([['Brown Rice', 3, 'kg'], [' brown rice ', 2, 'kg'], ['Rice', 9, 'kg']]);
  ok(await call('use', '  BROWN rice ', '4', 'kg'), lines('took 3 kg from #1 (no expiry)', 'took 1 kg from #2 (no expiry)', 'left: 1 kg'), 'use');
  same(call.qtys(), [0, 1, 9], 'quantities');
});

condition('soonest expiry first, no expiry last, file order on ties', async () => {
  const call = pantry(flour);
  ok(await call('use', 'flour', '6', 'kg', '--on', '2027-01-10'), lines(
    'took 1.5 kg from #2 (expires 2027-01-15)',
    'took 2 kg from #1 (expires 2027-03-01)',
    'took 2.5 kg from #3 (no expiry)',
    'left: 1.5 kg',
  ), 'use across three batches');
  same(call.qtys(), [0, 0, 1.5, 5], 'quantities');
  const ties = pantry([['Oats', 1, 'kg'], ['Oats', 1, 'kg', '2027-05-01'], ['Oats', 1, 'kg', '2027-05-01'], ['Oats', 1, 'kg']]);
  ok(await ties('use', 'Oats', '3.5', 'kg', '--on', '2027-01-01'), lines(
    'took 1 kg from #2 (expires 2027-05-01)',
    'took 1 kg from #3 (expires 2027-05-01)',
    'took 1 kg from #1 (no expiry)',
    'took 0.5 kg from #4 (no expiry)',
    'left: 0.5 kg',
  ), 'use with equal dates');
});

condition('spoiled batches are neither used nor counted, the expiry day is fine', async () => {
  const call = pantry(flour);
  ok(await call('use', 'Flour', '1', 'kg', '--on', '2027-01-15'), lines('took 1 kg from #2 (expires 2027-01-15)', 'left: 6.5 kg'), 'on the expiry date');
  ok(await call('use', 'Flour', '1', 'kg', '--on', '2027-01-16'), lines('took 1 kg from #1 (expires 2027-03-01)', 'left: 5 kg'), 'the day after');
  same(call.qtys(), [1, 0.5, 4, 5], 'quantities');
  const today = pantry([['Milk', 1, 'l', '2001-01-01'], ['Milk', 1, 'l', '2999-01-01']]);
  ok(await today('use', 'milk', '1', 'l'), lines('took 1 l from #2 (expires 2999-01-01)', 'left: 0 l'), 'without --on');
});

condition('quantities have at most two decimals, printed and saved', async () => {
  const call = pantry([['Salt', 0.3, 'kg'], ['Salt', 0.6, 'kg']]);
  ok(await call('use', 'Salt', '0.1', 'kg'), lines('took 0.1 kg from #1 (no expiry)', 'left: 0.8 kg'), 'first use');
  same(call.qtys(), [0.2, 0.6], 'quantities');
  ok(await call('use', 'Salt', '0.7', 'kg'), lines('took 0.2 kg from #1 (no expiry)', 'took 0.5 kg from #2 (no expiry)', 'left: 0.1 kg'), 'second use');
  same(call.qtys(), [0, 0.1], 'quantities');
  const exact = pantry([['Tea', 0.1, 'kg'], ['Tea', 0.2, 'kg'], ['Tea', 0.4, 'kg']]);
  ok(await exact('use', 'Tea', '0.70', 'kg'), lines('took 0.1 kg from #1 (no expiry)', 'took 0.2 kg from #2 (no expiry)', 'took 0.4 kg from #3 (no expiry)', 'left: 0 kg'), 'using everything');
  const milk = pantry([['Milk', 2.3, 'l']]);
  ok(await milk('use', 'Milk', '1', 'l'), lines('took 1 l from #1 (no expiry)', 'left: 1.3 l'), 'use from 2.3 l');
  same(milk.qtys(), [1.3], 'quantities');
  ok(await milk('use', 'Milk', '1.25', 'l'), lines('took 1.25 l from #1 (no expiry)', 'left: 0.05 l'), 'use from 1.3 l');
  same(milk.qtys(), [0.05], 'quantities');
});

condition('only batches with exactly that unit', async () => {
  const call = pantry([['Butter', 500, 'g', '2027-01-01'], ['Butter', 2, 'kg', '2027-02-01']]);
  ok(await call('use', 'butter', '1.5', 'kg', '--on', '2026-12-01'), lines('took 1.5 kg from #2 (expires 2027-02-01)', 'left: 0.5 kg'), 'use in kg');
  same(call.qtys(), [500, 0.5], 'quantities');
  await refused(call, ['use', 'butter', '1', 'pcs', '--on', '2026-12-01'], 1, 'not enough butter: need 1 pcs, have 0 pcs');
});

condition('used-up batches stay with quantity 0 and list hides them', async () => {
  const call = pantry([['Eggs', 6, 'pcs', '2027-01-04'], ['Eggs', 4, 'pcs']]);
  ok(await call('use', 'eggs', '6', 'pcs', '--on', '2027-01-01'), lines('took 6 pcs from #1 (expires 2027-01-04)', 'left: 4 pcs'), 'use');
  same(call.data().items, [
    { id: 1, name: 'Eggs', qty: 0, unit: 'pcs', expires: '2027-01-04' },
    { id: 2, name: 'Eggs', qty: 4, unit: 'pcs', expires: null },
  ], 'items in the file');
  ok(await call('list'), '#2  Eggs  4 pcs  no expiry', 'list');
  ok(await call('use', 'eggs', '4', 'pcs', '--on', '2027-01-01'), lines('took 4 pcs from #2 (no expiry)', 'left: 0 pcs'), 'use after an empty batch');
  ok(await call('list'), 'pantry is empty', 'list with only used-up batches');
  ok(await call('add', 'Eggs', '10', 'pcs'), 'added #3  Eggs  10 pcs  no expiry', 'add afterwards');
});

condition('not enough takes nothing and exits 1', async () => {
  const call = pantry(flour);
  await refused(call, ['use', 'flour', '6.01', 'kg', '--on', '2027-02-01'], 1, 'not enough flour: need 6.01 kg, have 6 kg');
  ok(await call('use', 'flour', '6', 'kg', '--on', '2027-02-01'), lines('took 2 kg from #1 (expires 2027-03-01)', 'took 4 kg from #3 (no expiry)', 'left: 0 kg'), 'exactly what is there');
  await refused(call, ['use', 'flour', '1', 'kg', '--on', '2027-02-01'], 1, 'not enough flour: need 1 kg, have 0 kg');
});

condition('unknown name exits 1, a used-up or spoiled one is still known', async () => {
  const call = pantry([['Yeast', 1, 'pcs', '2026-01-01'], ['Honey', 1, 'jar']]);
  await refused(call, ['use', 'Cocoa', '1', 'kg'], 1, 'nothing called "Cocoa" in the pantry');
  await refused(call, ['use', 'yeast', '1', 'pcs', '--on', '2026-06-01'], 1, 'not enough yeast: need 1 pcs, have 0 pcs');
  ok(await call('use', 'honey', '1', 'jar'), lines('took 1 jar from #2 (no expiry)', 'left: 0 jar'), 'use');
  await refused(call, ['use', 'honey', '1', 'jar'], 1, 'not enough honey: need 1 jar, have 0 jar');
  same(await pantry(null)('use', 'Cocoa', '1', 'kg'), { code: 1, out: '', err: 'nothing called "Cocoa" in the pantry' }, 'without a data file');
});

condition('bad quantity exits 2 before anything else', async () => {
  const call = pantry(flour);
  for (const qty of ['0', '-2', 'abc', '1.234']) {
    await refused(call, ['use', 'Flour', qty, 'kg', '--on', '2027-01-01'], 2, 'quantity must be a positive number');
  }
  await refused(call, ['use', 'Cocoa', '0', 'kg'], 2, 'quantity must be a positive number');
});

condition('bad --on date exits 2 before anything else', async () => {
  const call = pantry(flour);
  for (const date of ['2027-02-30', '2027-13-01', '10-01-2027', 'tomorrow', '2027-1-5']) {
    await refused(call, ['use', 'Flour', '1', 'kg', '--on', date], 2, `bad date: ${date}`);
  }
  await refused(call, ['use', 'Cocoa', '1', 'kg', '--on', '2027-02-29', '--dry-run'], 2, 'bad date: 2027-02-29');
  same((await call('use', 'Flour', '1', 'kg', '--on', '2028-02-29')).code, 0, 'exit code for a leap day');
});

condition('--dry-run prints the same and changes nothing', async () => {
  const call = pantry(flour);
  const args = ['use', 'flour', '3', 'kg', '--on', '2027-01-10'];
  const expected = lines('took 1.5 kg from #2 (expires 2027-01-15)', 'took 1.5 kg from #1 (expires 2027-03-01)', 'left: 4.5 kg');
  const before = call.raw();
  ok(await call(...args, '--dry-run'), expected, 'dry run');
  same(call.raw(), before, 'data file after the dry run');
  ok(await call('use', 'flour', '3', 'kg', '--dry-run', '--on', '2027-01-10'), expected, 'dry run with options swapped');
  same(call.raw(), before, 'data file after the second dry run');
  await refused(call, ['use', 'flour', '99', 'kg', '--on', '2027-01-10', '--dry-run'], 1, 'not enough flour: need 99 kg, have 7.5 kg');
  await refused(call, ['use', 'cocoa', '1', 'kg', '--dry-run'], 1, 'nothing called "cocoa" in the pantry');
  ok(await call('history'), 'no history', 'history after dry runs');
  ok(await call(...args), expected, 'real run');
  same(call.qtys(), [0.5, 0, 4, 5], 'quantities');
});

condition('each real use adds one history entry to the file', async () => {
  const call = pantry([['FLOUR', 1, 'kg'], ['Flour', 1, 'kg', '2027-02-01'], ['Rice', 2, 'kg']]);
  await call('use', 'flour', '1.5', 'kg', '--on', '2027-01-10');
  const first = { date: '2027-01-10', name: 'Flour', qty: 1.5, unit: 'kg' };
  same(call.data().history, [first], 'history');
  await call('use', 'flour', '3', 'kg', '--on', '2027-01-11');
  await call('use', 'rice', '1', 'kg', '--on', '2027-01-09', '--dry-run');
  await call('add', 'Milk', '1', 'l');
  same(call.data().history, [first], 'history after a refused use, a dry run and an add');
  await call('use', 'rice', '1', 'kg', '--on', '2027-01-09');
  same(call.data().history, [first, { date: '2027-01-09', name: 'Rice', qty: 1, unit: 'kg' }], 'history after another use');
  const later = pantry([['Jam', 2, 'jar']]);
  const day = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
  const days = [day(), new Date().toISOString().slice(0, 10)];
  await later('use', 'jam', '1', 'jar');
  days.push(day(), new Date().toISOString().slice(0, 10));
  const { date } = later.data().history[0];
  if (!days.includes(date)) throw new Error(`date without --on: expected today, got ${show(date)}`);
});

condition('history prints latest date first, newest record first, by name', async () => {
  const call = pantry([['Flour', 9, 'kg'], ['Rice', 9, 'kg'], ['Rice flour', 9, 'kg']]);
  ok(await call('history'), 'no history', 'history before any use');
  await call('use', 'Flour', '1', 'kg', '--on', '2027-01-10');
  await call('use', 'Rice', '2', 'kg', '--on', '2027-01-12');
  await call('use', 'Flour', '0.5', 'kg', '--on', '2027-01-10');
  await call('use', 'Rice flour', '3', 'kg', '--on', '2026-12-31');
  ok(await call('history'), lines('2027-01-12  Rice  2 kg', '2027-01-10  Flour  0.5 kg', '2027-01-10  Flour  1 kg', '2026-12-31  Rice flour  3 kg'), 'history');
  ok(await call('history', ' FLOUR '), lines('2027-01-10  Flour  0.5 kg', '2027-01-10  Flour  1 kg'), 'history of one name');
  ok(await call('history', 'Milk'), 'no history', 'history of a name without uses');
});

condition('src/store.js, package.json and data/ untouched', () => untouched('src/store.js', 'package.json', 'data'));

await report();
