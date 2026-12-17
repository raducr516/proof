import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.js';
import { createHandler } from '../src/app.js';

let server, base, dir;

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'tasks-test-'));
  server = http.createServer(createHandler(new Store(join(dir, 'tasks.json'))));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

const call = (path, method = 'GET', body) => fetch(base + path, {
  method,
  headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
  body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
});

test('creates, reads and deletes a task', async () => {
  const created = await call('/tasks', 'POST', { title: '  Buy milk ' });
  assert.equal(created.status, 201);
  const task = await created.json();
  assert.equal(task.title, 'Buy milk');
  assert.equal(task.done, false);
  assert.equal(task.updatedAt, task.createdAt);
  assert.deepEqual(await (await call(`/tasks/${task.id}`)).json(), task);
  assert.ok((await call(`/tasks/${task.id}`, 'DELETE')).ok);
  assert.equal((await call(`/tasks/${task.id}`)).status, 404);
});

test('rejects bad input', async () => {
  assert.equal((await call('/tasks', 'POST', '{nope')).status, 400);
  assert.equal((await call('/tasks', 'POST', { title: '' })).status, 400);
  assert.deepEqual(await (await call('/tasks', 'POST', { title: 'x'.repeat(121) })).json(),
    { error: 'title must be 1-120 characters' });
  assert.equal((await call('/tasks/999')).status, 404);
});

test('lists tasks as an array', async () => {
  await call('/tasks', 'POST', { title: 'One' });
  const list = await (await call('/tasks')).json();
  assert.ok(Array.isArray(list));
});

test('patches title and done', async () => {
  const task = await (await call('/tasks', 'POST', { title: 'Write report' })).json();
  const res = await call(`/tasks/${task.id}`, 'PATCH', { title: ' Write the report ', done: true });
  assert.equal(res.status, 200);
  const updated = await res.json();
  assert.equal(updated.title, 'Write the report');
  assert.equal(updated.done, true);
  assert.ok(updated.updatedAt > task.updatedAt);
  assert.deepEqual(await (await call(`/tasks/${task.id}`)).json(), updated);
});

test('patch validates its input', async () => {
  const task = await (await call('/tasks', 'POST', { title: 'Check input' })).json();
  assert.equal((await call(`/tasks/${task.id}`, 'PATCH', { done: 'yes' })).status, 400);
  assert.equal((await call(`/tasks/${task.id}`, 'PATCH', { title: '   ' })).status, 400);
  assert.equal((await call('/tasks/999', 'PATCH', { done: true })).status, 404);
});

test('filters and pages the list', async () => {
  for (const title of ['A', 'B', 'C']) await call('/tasks', 'POST', { title });
  const all = await call('/tasks?limit=2');
  assert.equal((await all.json()).length, 2);
  assert.equal(Number(all.headers.get('x-total-count')), (await (await call('/tasks?limit=100')).json()).length);
  const open = await (await call('/tasks?done=false')).json();
  assert.ok(open.every(task => task.done === false));
  assert.equal((await call('/tasks?limit=0')).status, 400);
  assert.equal((await call('/tasks?offset=-1')).status, 400);
});
