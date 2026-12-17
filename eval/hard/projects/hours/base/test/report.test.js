import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseRow } from '../src/parse.js';
import { summarize, total, formatText } from '../src/report.js';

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

test('summarize sorts projects by name', () => {
  assert.deepEqual(summarize(parseCsv(csv)), [{ name: 'Apollo', hours: 4.5 }, { name: 'Website', hours: 5.25 }]);
  assert.equal(total(summarize(parseCsv(csv))), 9.75);
});

test('formatText pads names and right-aligns hours', () => {
  assert.equal(formatText(summarize(parseCsv(csv))),
    'Apollo                  4.50\nWebsite                 5.25\nTOTAL                   9.75\n');
});
