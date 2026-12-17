import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../bin/hours.js', import.meta.url));
const run = (args, input) => spawnSync(process.execPath, [bin, ...args], { input, encoding: 'utf8' });

const csv = [
  'date,project,hours',
  '2026-11-02,Website,3',
  '2026-11-04,Apollo,1:30',
  '2026-11-04,Website,2',
  '2026-11-06,Support,0:45',
].join('\n') + '\n';

test('reads standard input and prints the report', () => {
  const result = run(['-'], csv);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /^Apollo +1\.50$/m);
  assert.match(result.stdout, /^TOTAL +7\.25$/m);
});

test('--from and --to limit the entries', () => {
  const result = run(['--from', '2026-11-03', '--to', '2026-11-05', '-'], csv);
  assert.match(result.stdout, /^TOTAL +3\.50$/m);
  assert.doesNotMatch(result.stdout, /Support/);
});

test('--json prints projects and total', () => {
  const input = 'date,project,hours\n2026-11-02,Apollo,3\n2026-11-03,Support,1:30\n2026-11-03,Website,0:45\n';
  const result = run(['--json', '-'], input);
  assert.deepEqual(JSON.parse(result.stdout), {
    projects: [{ name: 'Apollo', hours: 3 }, { name: 'Support', hours: 1.5 }, { name: 'Website', hours: 0.75 }],
    total: 5.25,
  });
});

test('--sort hours puts the largest project first', () => {
  const result = run(['--sort', 'hours', '-'], csv);
  assert.deepEqual(result.stdout.trim().split('\n').map(l => l.split(/ +/)[0]), ['Website', 'Apollo', 'Support', 'TOTAL']);
});

test('bad rows are reported on stderr and skipped', () => {
  const result = run(['-'], csv + '2026-11-07,Apollo,lots\n');
  assert.match(result.stderr, /^line 6: invalid hours "lots"$/m);
  assert.match(result.stdout, /^TOTAL +7\.25$/m);
});

test('usage errors exit with 2', () => {
  assert.equal(run(['--nope', '-'], csv).status, 2);
  assert.match(run(['--nope', '-'], csv).stderr, /unknown option: --nope/);
  assert.equal(run(['--from', '2026-13-01', '-'], csv).status, 2);
  assert.match(run(['--from', '2026-13-01', '-'], csv).stderr, /invalid date: 2026-13-01/);
});
