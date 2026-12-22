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
