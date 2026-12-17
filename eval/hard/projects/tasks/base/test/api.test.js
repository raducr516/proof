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
  assert.deepEqual(await (await call(`/tasks/${task.id}`)).json(), task);
  assert.ok((await call(`/tasks/${task.id}`, 'DELETE')).ok);
  assert.equal((await call(`/tasks/${task.id}`)).status, 404);
});

test('rejects bad input', async () => {
  assert.equal((await call('/tasks', 'POST', '{nope')).status, 400);
  assert.equal((await call('/tasks', 'POST', { title: '' })).status, 400);
  assert.equal((await call('/tasks/999')).status, 404);
});

test('lists tasks as an array', async () => {
  await call('/tasks', 'POST', { title: 'One' });
  const list = await (await call('/tasks')).json();
  assert.ok(Array.isArray(list));
});
