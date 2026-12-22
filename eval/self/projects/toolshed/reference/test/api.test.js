import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/routes.js';

async function setup(t) {
  const file = join(mkdtempSync(join(tmpdir(), 'toolshed-')), 'data.json');
  const server = createServer(createApp(file));
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => server.close());
  return async (method, path, body) => {
    const response = await fetch(`http://localhost:${server.address().port}${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
}

test('a new tool can be read back', async (t) => {
  const call = await setup(t);
  const created = await call('POST', '/tools', { name: ' Ladder ' });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, 'Ladder');
  assert.equal((await call('GET', '/tools/1')).body.name, 'Ladder');
  assert.equal((await call('GET', '/tools')).body.length, 1);
});

test('a tool needs a name', async (t) => {
  const call = await setup(t);
  assert.deepEqual(await call('POST', '/tools', {}), { status: 400, body: { error: 'name is required' } });
});

test('an unknown tool is a 404', async (t) => {
  const call = await setup(t);
  assert.deepEqual(await call('GET', '/tools/9'), { status: 404, body: { error: 'tool not found' } });
});

test('a tool that is in the shed cannot be returned', async (t) => {
  const call = await setup(t);
  await call('POST', '/tools', { name: 'Ladder' });
  const answer = await call('POST', '/tools/1/return', { date: '2026-05-01' });
  assert.deepEqual(answer, { status: 409, body: { error: 'not on loan' } });
});

test('a returned tool is held for the first in line', async (t) => {
  const call = await setup(t);
  await call('POST', '/tools', { name: 'Ladder' });
  const loan = await call('POST', '/tools/1/checkout', { member: 'Ioana', date: '2026-05-01', days: 7 });
  assert.deepEqual(loan.body.loan, { member: 'Ioana', date: '2026-05-01', due: '2026-05-08' });
  assert.deepEqual(await call('POST', '/tools/1/holds', { member: 'Marc' }), { status: 201, body: { position: 1 } });
  assert.equal((await call('POST', '/tools/1/holds', { member: ' ioana' })).body.error, 'you already have this tool');
  const back = await call('POST', '/tools/1/return', { date: '2026-05-10' });
  assert.deepEqual([back.body.status, back.body.lateDays], ['held', 2]);
  const refused = await call('POST', '/tools/1/checkout', { member: 'Ana', date: '2026-05-10' });
  assert.deepEqual(refused, { status: 409, body: { error: 'held for Marc' } });
  const next = await call('POST', '/tools/1/checkout', { member: 'MARC', date: '2026-05-10' });
  assert.equal(next.body.loan.due, '2026-05-24');
  assert.deepEqual((await call('GET', '/tools/1/holds')).body, { waiting: [] });
});

test('two tools per person at most', async (t) => {
  const call = await setup(t);
  for (const name of ['Ladder', 'Saw', 'Drill']) await call('POST', '/tools', { name });
  const checkout = (id) => call('POST', `/tools/${id}/checkout`, { member: 'Ana', date: '2026-05-01' });
  assert.equal((await checkout(1)).status, 200);
  assert.equal((await checkout(2)).status, 200);
  assert.deepEqual(await checkout(3), { status: 409, body: { error: 'loan limit reached' } });
  const overdue = await call('GET', '/overdue?date=2026-05-16');
  assert.deepEqual(overdue.body.map((entry) => [entry.id, entry.lateDays]), [[1, 1], [2, 1]]);
});
