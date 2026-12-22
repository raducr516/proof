import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/commands.js';

function setup() {
  const file = join(mkdtempSync(join(tmpdir(), 'pantry-')), 'pantry.json');
  return (...args) => {
    const out = [];
    const err = [];
    const code = run(args, { file, out: (l) => out.push(l), err: (l) => err.push(l) });
    return { code, out, err };
  };
}

test('an empty pantry says so', () => {
  const pantry = setup();
  assert.deepEqual(pantry('list').out, ['pantry is empty']);
});

test('added batches are listed with their number', () => {
  const pantry = setup();
  pantry('add', 'Flour', '2', 'kg', '--expires', '2027-03-01');
  pantry('add', 'Rice', '0.5', 'kg');
  assert.deepEqual(pantry('list').out, [
    '#1  Flour  2 kg  expires 2027-03-01',
    '#2  Rice  0.5 kg  no expiry',
  ]);
});

test('a bad quantity is refused', () => {
  const pantry = setup();
  const result = pantry('add', 'Flour', 'lots', 'kg');
  assert.equal(result.code, 2);
  assert.deepEqual(result.err, ['quantity must be a positive number']);
  assert.deepEqual(pantry('list').out, ['pantry is empty']);
});

test('an unknown command prints the usage', () => {
  const result = setup()('cook');
  assert.equal(result.code, 2);
  assert.match(result.err[0], /^usage:/);
});

test('use takes the batch that expires soonest and keeps the empty one hidden', () => {
  const pantry = setup();
  pantry('add', 'Flour', '2', 'kg', '--expires', '2027-03-01');
  pantry('add', 'Flour', '1.5', 'kg', '--expires', '2027-01-15');
  const result = pantry('use', 'flour', '2', 'kg', '--on', '2027-01-15');
  assert.deepEqual(result.out, [
    'took 1.5 kg from #2 (expires 2027-01-15)',
    'took 0.5 kg from #1 (expires 2027-03-01)',
    'left: 1.5 kg',
  ]);
  assert.deepEqual(pantry('list').out, ['#1  Flour  1.5 kg  expires 2027-03-01']);
  assert.deepEqual(pantry('history', 'FLOUR').out, ['2027-01-15  Flour  2 kg']);
});

test('spoiled batches do not count and nothing is taken when short', () => {
  const pantry = setup();
  pantry('add', 'Milk', '3', 'l', '--expires', '2026-12-30');
  const result = pantry('use', 'Milk', '1', 'l', '--on', '2026-12-31');
  assert.equal(result.code, 1);
  assert.deepEqual(result.err, ['not enough Milk: need 1 l, have 0 l']);
  assert.deepEqual(pantry('history').out, ['no history']);
});

test('a dry run changes nothing', () => {
  const pantry = setup();
  pantry('add', 'Rice', '0.3', 'kg');
  assert.deepEqual(pantry('use', 'Rice', '0.1', 'kg', '--dry-run').out, [
    'took 0.1 kg from #1 (no expiry)',
    'left: 0.2 kg',
  ]);
  assert.deepEqual(pantry('list').out, ['#1  Rice  0.3 kg  no expiry']);
});

test('bad quantities and dates are refused', () => {
  const pantry = setup();
  for (const qty of ['0', '-2', 'abc', '1.234']) {
    assert.equal(pantry('use', 'Rice', qty, 'kg').code, 2, qty);
  }
  assert.deepEqual(pantry('use', 'Rice', '1', 'kg', '--on', '2027-02-30').err, ['bad date: 2027-02-30']);
});
