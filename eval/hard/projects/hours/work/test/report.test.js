import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseRow, parseHours, readEntries, isDate } from '../src/parse.js';
import { summarize, total, formatText, formatJson, inRange } from '../src/report.js';

const csv = 'date,project,hours\n2026-11-02,Website,3\n\n2026-11-02,Apollo,4.5\n2026-11-03,Website,2.25\n';

test('parseCsv numbers lines from the header', () => {
  assert.deepEqual(parseCsv(csv).map(e => e.line), [2, 4, 5]);
});

test('parseRow rejects bad rows', () => {
  assert.throws(() => parseRow('2026-11-02,Apollo'), /expected 3 fields/);
  assert.throws(() => parseRow('02/11/2026,Apollo,1'), /invalid date/);
  assert.throws(() => parseRow('2026-11-02,Apollo,lots'), /invalid hours/);
  assert.throws(() => parseCsv('date,project,hours\n2026-11-02,,1\n'), /line 2: missing project/);
});

test('parseHours reads decimals and H:MM', () => {
  assert.equal(parseHours('2.5'), 2.5);
  assert.equal(parseHours('1:30'), 1.5);
  assert.equal(parseHours('0:45'), 0.75);
  assert.equal(parseHours('1:75'), null);
  assert.equal(parseHours('-1'), null);
});

test('readEntries keeps good rows and reports bad ones', () => {
  const result = readEntries('date,project,hours\n2026-11-02,Apollo,1\n2026-11-02,Apollo,x\n');
  assert.equal(result.entries.length, 1);
  assert.deepEqual(result.problems, ['line 3: invalid hours "x"']);
});

test('isDate checks the calendar', () => {
  assert.equal(isDate('2026-11-30'), true);
  assert.equal(isDate('2026-11-31'), false);
  assert.equal(isDate('2026-1-3'), false);
});

test('summarize sorts projects by name', () => {
  assert.deepEqual(summarize(parseCsv(csv)), [{ name: 'Apollo', hours: 4.5 }, { name: 'Website', hours: 5.25 }]);
  assert.equal(total(summarize(parseCsv(csv))), 9.75);
});

test('summarize can sort by hours', () => {
  assert.deepEqual(summarize(parseCsv(csv), 'hours').map(p => p.name), ['Website', 'Apollo']);
});

test('inRange filters by date', () => {
  const entries = parseCsv(csv);
  assert.equal(inRange(entries, '2026-11-03', null).length, 1);
  assert.equal(inRange(entries, null, null).length, 3);
});

test('formatText pads names and right-aligns hours', () => {
  assert.equal(formatText(summarize(parseCsv(csv))),
    'Apollo                  4.50\nWebsite                 5.25\nTOTAL                   9.75\n');
});

test('formatJson', () => {
  assert.equal(formatJson(summarize(parseCsv(csv))),
    '{"projects":[{"name":"Apollo","hours":4.5},{"name":"Website","hours":5.25}],"total":9.75}\n');
});
