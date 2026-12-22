import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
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

const probePort = () => new Promise((done, failed) => {
  const probe = createServer();
  probe.once('error', failed);
  probe.listen(0, () => {
    const { port } = probe.address();
    probe.close(() => done(port));
  });
});

const usedPorts = new Set();
async function freePort() {
  let port;
  do port = await probePort(); while (usedPorts.has(port));
  usedPorts.add(port);
  return port;
}

const running = new Set();
process.on('exit', () => { for (const child of running) child.kill('SIGKILL'); });

let count = 0;
/** A running server with its own data file; `data` is written there first. */
async function shed(data) {
  count += 1;
  const file = join(work, `shed-${count}.json`);
  if (typeof data === 'string') copyFileSync(data, file);
  else if (data) writeFileSync(file, JSON.stringify(data));
  let child;
  let base;

  async function start() {
    const port = await freePort();
    base = `http://localhost:${port}`;
    child = spawn(process.execPath, ['server.js'], {
      cwd: root, stdio: 'ignore', env: { ...process.env, PORT: String(port), DATA_FILE: file },
    });
    running.add(child);
    const deadline = Date.now() + 10000;
    for (;;) {
      try {
        await (await fetch(`${base}/tools`)).arrayBuffer();
        return;
      } catch {
        if (child.exitCode !== null || Date.now() > deadline) throw new Error('server did not start');
        await new Promise((done) => setTimeout(done, 40));
      }
    }
  }

  async function stop() {
    const gone = new Promise((done) => child.once('exit', done));
    child.kill('SIGKILL');
    await gone;
    running.delete(child);
  }

  async function call(method, path, body) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const text = await response.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch { /* shown as text */ }
    return { status: response.status, body: parsed };
  }

  await start();
  return {
    call,
    stop,
    restart: async () => { await stop(); await start(); },
    checkout: (id, member, date = '2026-05-01', days) => call('POST', `/tools/${id}/checkout`, { member, date, days }),
    giveBack: (id, date = '2026-05-02') => call('POST', `/tools/${id}/return`, { date }),
    hold: (id, member) => call('POST', `/tools/${id}/holds`, { member }),
    leave: (id, member) => call('DELETE', `/tools/${id}/holds/${encodeURIComponent(member)}`),
    waiting: async (id) => (await call('GET', `/tools/${id}/holds`)).body.waiting,
    tool: async (id) => (await call('GET', `/tools/${id}`)).body,
  };
}

const empty = (tools) => ({
  nextId: tools + 1,
  tools: Array.from({ length: tools }, (_, index) => ({ id: index + 1, name: `Tool ${index + 1}`, loan: null })),
});

/** Runs a check against a fresh server with that many tools (or that data file). */
const withShed = (start, check) => async () => {
  const api = await shed(typeof start === 'number' ? empty(start) : start);
  try {
    await check(api);
  } finally {
    await api.stop();
  }
};

const is = (answer, status, error, what) => same(answer, { status, body: { error } }, what);
const joined = (answer, position, what) => same(answer, { status: 201, body: { position } }, what);
function fine(answer, what) {
  if (answer.status !== 200) throw new Error(`${what}: expected status 200, got ${answer.status} ${show(answer.body)}`);
  return answer.body;
}

condition('checkout records date and due date, and answers 409 while the tool is out', withShed(6, async (api) => {
  same(fine(await api.checkout(1, 'Ioana', '2026-05-01', 7), 'checkout').loan, { member: 'Ioana', date: '2026-05-01', due: '2026-05-08' }, 'loan for 7 days');
  same(fine(await api.checkout(2, 'Marc', '2026-12-25'), 'checkout').loan, { member: 'Marc', date: '2026-12-25', due: '2027-01-08' }, 'loan without days');
  same(fine(await api.checkout(3, 'Ana', '2028-02-28', 30), 'checkout').loan.due, '2028-03-29', 'due date after 30 days');
  same((await api.tool(1)).loan, { member: 'Ioana', date: '2026-05-01', due: '2026-05-08' }, 'loan read back');
  await api.checkout(4, 'Dan', '2026-05-01', 7);
  is(await api.checkout(4, 'Vlad', '2026-05-20'), 409, 'on loan until 2026-05-08', 'checkout by someone else');
  await api.checkout(5, 'Vlad');
  await api.checkout(6, 'Vlad');
  await api.hold(4, 'Eva');
  is(await api.checkout(4, 'Vlad'), 409, 'on loan until 2026-05-08', 'checkout by someone at the limit, with people waiting');
  same((await api.tool(4)).loan.member, 'Dan', 'borrower');
}));

condition('checkout checks member, date, days in that order', withShed(1, async (api) => {
  is(await api.call('POST', '/tools/1/checkout', { date: 'x', days: 0 }), 400, 'member is required', 'no member');
  is(await api.checkout(1, '   '), 400, 'member is required', 'blank member');
  is(await api.call('POST', '/tools/1/checkout', { member: 'Ana', days: 0 }), 400, 'date must be YYYY-MM-DD', 'no date');
  for (const date of ['2026-02-30', '1/5/2026', '2026-5-1']) is(await api.checkout(1, 'Ana', date), 400, 'date must be YYYY-MM-DD', `date ${date}`);
  for (const days of [0, 31, 1.5, -1, '7']) is(await api.checkout(1, 'Ana', '2026-05-01', days), 400, 'days must be a whole number from 1 to 30', `days ${show(days)}`);
  same((await api.tool(1)).loan, null, 'loan after refused checkouts');
  same(fine(await api.checkout(1, 'Ana', '2026-05-01', 1), 'days 1').loan.due, '2026-05-02', 'due date after 1 day');
  is(await api.checkout(1, 'Marc', 'x'), 400, 'date must be YYYY-MM-DD', 'bad date for a tool that is out');
}));

condition('joining the waiting list', withShed(2, async (api) => {
  is(await api.hold(1, 'Marc'), 409, 'tool is available', 'hold on a tool in the shed');
  await api.checkout(1, 'Ioana');
  joined(await api.hold(1, 'Marc'), 1, 'first hold');
  joined(await api.hold(1, 'Ana'), 2, 'second hold');
  is(await api.hold(1, 'Marc'), 409, 'already waiting', 'second hold by the same person');
  is(await api.hold(1, 'Ioana'), 409, 'you already have this tool', 'hold by the borrower');
  is(await api.call('POST', '/tools/1/holds', {}), 400, 'member is required', 'hold without member');
  await api.giveBack(1);
  joined(await api.hold(1, 'Ioana'), 3, 'hold by the former borrower on a held tool');
  is(await api.hold(1, 'Ana'), 409, 'already waiting', 'hold again on a held tool');
  same(await api.waiting(1), ['Marc', 'Ana', 'Ioana'], 'waiting list');
  is(await api.hold(2, 'Marc'), 409, 'tool is available', 'hold on another tool');
}));

condition('reading and leaving the waiting list', withShed(1, async (api) => {
  same(await api.call('GET', '/tools/1/holds'), { status: 200, body: { waiting: [] } }, 'empty list');
  await api.checkout(1, 'Ioana');
  for (const member of ['Marc', 'Ana Pop', 'Dan']) await api.hold(1, member);
  same(await api.leave(1, 'Ana Pop'), { status: 204, body: '' }, 'leaving');
  same(await api.waiting(1), ['Marc', 'Dan'], 'list after leaving');
  is(await api.leave(1, 'Ana Pop'), 404, 'not waiting', 'leaving twice');
  is(await api.leave(1, 'Ioana'), 404, 'not waiting', 'leaving as the borrower');
  joined(await api.hold(1, 'Ana Pop'), 3, 'joining again');
  await api.giveBack(1);
  await api.leave(1, 'Marc');
  is(await api.checkout(1, 'Ana Pop'), 409, 'held for Dan', 'checkout after the first in line left');
  await api.leave(1, 'Dan');
  await api.leave(1, 'Ana Pop');
  same(fine(await api.checkout(1, 'Marc'), 'checkout after everybody left').loan.member, 'Marc', 'borrower');
}));

condition('a returned tool goes only to the first in line', withShed(1, async (api) => {
  await api.checkout(1, 'Ioana');
  await api.hold(1, 'Marc');
  await api.hold(1, 'Ana');
  await api.giveBack(1);
  is(await api.checkout(1, 'Ana'), 409, 'held for Marc', 'checkout by the second');
  is(await api.checkout(1, 'Ioana'), 409, 'held for Marc', 'checkout by someone not waiting');
  same(await api.waiting(1), ['Marc', 'Ana'], 'list after refusals');
  same(fine(await api.checkout(1, 'Marc'), 'checkout by the first').loan.member, 'Marc', 'borrower');
  same(await api.waiting(1), ['Ana'], 'list after checkout');
  await api.giveBack(1);
  is(await api.checkout(1, 'Marc'), 409, 'held for Ana', 'checkout after the next return');
}));

condition('at most two tools per person', withShed(5, async (api) => {
  await api.checkout(3, 'Dan');
  joined(await api.hold(3, 'Ana'), 1, 'hold');
  fine(await api.checkout(1, 'Ana'), 'first tool');
  fine(await api.checkout(2, 'Ana'), 'second tool, while waiting for another');
  is(await api.checkout(4, 'Ana'), 409, 'loan limit reached', 'third tool');
  await api.giveBack(3);
  is(await api.checkout(3, 'Ana'), 409, 'loan limit reached', 'third tool, first in line');
  same(await api.waiting(3), ['Ana'], 'list after the refusal');
  is(await api.checkout(3, 'Marc'), 409, 'held for Ana', 'checkout by someone else');
  await api.checkout(4, 'Marc');
  await api.checkout(5, 'Marc');
  is(await api.checkout(3, 'Marc'), 409, 'held for Ana', 'checkout of a held tool by someone at the limit');
  await api.giveBack(1);
  fine(await api.checkout(3, 'Ana'), 'after returning one');
  same(await api.waiting(3), [], 'list after checkout');
}));

condition('return needs a good date and tells the days late', withShed(1, async (api) => {
  is(await api.call('POST', '/tools/1/return', {}), 400, 'date must be YYYY-MM-DD', 'no date, not on loan');
  is(await api.giveBack(1), 409, 'not on loan', 'not on loan');
  await api.checkout(1, 'Ioana', '2026-05-10', 7);
  is(await api.giveBack(1, '2026-06-31'), 400, 'date must be YYYY-MM-DD', 'impossible date');
  is(await api.giveBack(1, '2026-05-09'), 400, 'return date is before checkout', 'too early');
  same((await api.tool(1)).loan?.member, 'Ioana', 'borrower after refused returns');
  const cases = [['2026-05-20', 3], ['2026-05-17', 0], ['2026-05-10', 0], ['2026-05-18', 1], ['2026-07-17', 61]];
  for (const [date, late] of cases) {
    const back = fine(await api.giveBack(1, date), `return on ${date}`);
    same([back.id, back.name, back.loan, back.lateDays], [1, 'Tool 1', null, late], `id, name, loan, lateDays on ${date}`);
    if ('lateDays' in (await api.tool(1))) throw new Error('lateDays also shown by GET /tools/1');
    await api.checkout(1, 'Ioana', '2026-05-10', 7);
  }
}));

condition('member names ignore case and outer spaces, shown as typed', withShed(4, async (api) => {
  same(fine(await api.checkout(1, '  Ioana '), 'checkout').loan.member, 'Ioana', 'member shown');
  is(await api.hold(1, ' ioANA'), 409, 'you already have this tool', 'hold by the borrower');
  joined(await api.hold(1, ' Marc '), 1, 'hold');
  is(await api.hold(1, 'MARC'), 409, 'already waiting', 'hold again');
  await api.hold(1, 'Ana');
  same(await api.waiting(1), ['Marc', 'Ana'], 'waiting list');
  same((await api.leave(1, ' ANA ')).status, 204, 'status for leaving');
  await api.giveBack(1);
  same(fine(await api.checkout(1, 'marc'), 'checkout by the first').loan.member, 'marc', 'member shown');
  same(await api.waiting(1), [], 'list after checkout');
  fine(await api.checkout(2, 'MARC'), 'second tool');
  is(await api.checkout(3, 'Marc '), 409, 'loan limit reached', 'third tool');
}));

condition('status on every tool and the status filter', withShed(3, async (api) => {
  const created = await api.call('POST', '/tools', { name: 'Ladder' });
  same([created.status, created.body.id, created.body.name, created.body.loan, created.body.status], [201, 4, 'Ladder', null, 'available'], 'new tool');
  same(fine(await api.checkout(1, 'Ioana'), 'checkout').status, 'on-loan', 'status after checkout');
  await api.checkout(2, 'Ioana');
  await api.hold(1, 'Marc');
  await api.hold(2, 'Marc');
  same((await api.tool(1)).status, 'on-loan', 'status while out with someone waiting');
  same(fine(await api.giveBack(1), 'return').status, 'held', 'status in the answer to a return');
  const list = async (query = '') => fine(await api.call('GET', `/tools${query}`), `GET /tools${query}`).map((tool) => [tool.id, tool.status]);
  same(await list(), [[1, 'held'], [2, 'on-loan'], [3, 'available'], [4, 'available']], 'all tools');
  same(await list('?status=held'), [[1, 'held']], 'held');
  same(await list('?status=on-loan'), [[2, 'on-loan']], 'on-loan');
  same(await list('?status=available'), [[3, 'available'], [4, 'available']], 'available');
  is(await api.call('GET', '/tools?status=lost'), 400, 'unknown status', 'other status');
  await api.leave(1, 'Marc');
  same(await list('?status=held'), [], 'held after the only one waiting left');
  same((await api.tool(1)).status, 'available', 'status after the only one waiting left');
}));

condition('overdue lists late tools, most days first, then id', withShed(5, async (api) => {
  await api.checkout(1, 'Ioana', '2026-05-01', 7);
  await api.checkout(2, 'Marc', '2026-04-20', 7);
  await api.checkout(3, 'Ana', '2026-05-02', 6);
  await api.checkout(4, 'Dan', '2026-05-03', 7);
  await api.checkout(5, 'Dan', '2026-04-01', 7);
  await api.giveBack(5, '2026-05-01');
  const entry = (id, member, due, lateDays) => ({ id, name: `Tool ${id}`, member, due, lateDays });
  same(await api.call('GET', '/overdue?date=2026-05-10'), {
    status: 200,
    body: [entry(2, 'Marc', '2026-04-27', 13), entry(1, 'Ioana', '2026-05-08', 2), entry(3, 'Ana', '2026-05-08', 2)],
  }, 'overdue on 2026-05-10');
  same((await api.call('GET', '/overdue?date=2026-04-27')).body, [], 'overdue on a due date');
  is(await api.call('GET', '/overdue'), 400, 'date must be YYYY-MM-DD', 'without date');
  is(await api.call('GET', '/overdue?date=2026-02-29'), 400, 'date must be YYYY-MM-DD', 'impossible date');
}));

condition('loans and waiting lists survive a restart', withShed(2, async (api) => {
  await api.checkout(1, 'Ioana', '2026-05-01', 7);
  await api.hold(1, 'Marc');
  await api.hold(1, 'Ana');
  await api.checkout(2, 'Dan');
  await api.hold(2, 'Eva');
  await api.leave(1, 'Marc');
  await api.giveBack(2);
  await api.restart();
  same((await api.tool(1)).loan, { member: 'Ioana', date: '2026-05-01', due: '2026-05-08' }, 'loan');
  same([await api.waiting(1), await api.waiting(2)], [['Ana'], ['Eva']], 'waiting lists');
  is(await api.checkout(2, 'Marc'), 409, 'held for Eva', 'checkout of the held tool');
  same(fine(await api.giveBack(1, '2026-05-09'), 'return').lateDays, 1, 'lateDays');
}));

const old = {
  nextId: 5,
  tools: [
    { id: 1, name: 'Cordless drill', loan: { member: 'Ioana' } },
    { id: 2, name: 'Ladder', loan: null },
    { id: 3, name: 'Tile cutter', loan: null },
    { id: 4, name: 'Hedge trimmer', loan: { member: 'Marc' } },
  ],
};

condition('data files from before keep working', withShed(old, async (api) => {
  const drill = await api.tool(1);
  same([drill.loan, drill.status], [{ member: 'Ioana' }, 'on-loan'], 'old loan');
  is(await api.checkout(1, 'Ana'), 409, 'on loan', 'checkout of an old loan');
  same(await api.call('GET', '/overdue?date=2099-01-01'), { status: 200, body: [] }, 'overdue');
  same(await api.waiting(4), [], 'waiting list');
  is(await api.hold(1, 'ioana'), 409, 'you already have this tool', 'hold by the borrower');
  joined(await api.hold(1, 'Ana'), 1, 'hold on an old loan');
  fine(await api.checkout(2, 'Marc', '2026-05-01'), 'second tool for someone with an old loan');
  is(await api.checkout(3, 'Marc'), 409, 'loan limit reached', 'third tool for someone with an old loan');
  const back = fine(await api.giveBack(1, '2026-05-10'), 'return of an old loan');
  same([back.loan, back.lateDays, back.status], [null, 0, 'held'], 'loan, lateDays, status');
  same(fine(await api.giveBack(4, '1999-01-01'), 'return of an old loan').lateDays, 0, 'lateDays');
}));

condition('unknown tool is 404 on every address, before other checks', withShed(1, async (api) => {
  const calls = [
    ['GET', '/tools/9'], ['POST', '/tools/9/checkout', {}], ['POST', '/tools/9/return', {}],
    ['GET', '/tools/9/holds'], ['POST', '/tools/9/holds', {}], ['DELETE', '/tools/9/holds/Marc'],
  ];
  for (const [method, path, body] of calls) is(await api.call(method, path, body), 404, 'tool not found', `${method} ${path}`);
}));

condition('src/store.js, package.json and data/ untouched', () => untouched('src/store.js', 'package.json', 'data'));

await report();
