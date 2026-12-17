import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL, applyFilters, newestFirst, monthsIn, monthLabel, loadFilters, saveFilters } from '../src/filters.js';

const expenses = [
  { id: '1', date: '2026-10-30', description: 'Rent', amount: 700, category: 'Housing' },
  { id: '2', date: '2026-11-02', description: 'Lunch', amount: 12.5, category: 'Food' },
  { id: '3', date: '2026-11-15', description: 'Train', amount: 30, category: 'Transport' },
  { id: '4', date: '2026-10-05', description: 'Groceries', amount: 54.2, category: 'Food' },
];

test('category and month filters combine', () => {
  const ids = list => list.map(e => e.id);
  assert.deepEqual(ids(applyFilters(expenses, { category: ALL, month: ALL })), ['1', '2', '3', '4']);
  assert.deepEqual(ids(applyFilters(expenses, { category: 'Food', month: ALL })), ['2', '4']);
  assert.deepEqual(ids(applyFilters(expenses, { category: 'Food', month: '2026-10' })), ['4']);
  assert.deepEqual(ids(applyFilters(expenses, { category: 'Housing', month: '2026-11' })), []);
});

test('newestFirst sorts by date descending without mutating', () => {
  assert.deepEqual(newestFirst(expenses).map(e => e.date), ['2026-11-15', '2026-11-02', '2026-10-30', '2026-10-05']);
  assert.equal(expenses[0].id, '1');
});

test('monthsIn lists months newest first with labels', () => {
  assert.deepEqual(monthsIn(expenses), ['2026-11', '2026-10']);
  assert.equal(monthLabel('2026-11'), 'November 2026');
  assert.equal(monthLabel('2027-01'), 'January 2027');
});

test('filters round-trip through storage', () => {
  const data = new Map();
  const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
  assert.equal(loadFilters(storage), null);
  saveFilters(storage, { category: 'Food', month: '2026-10' });
  assert.deepEqual(loadFilters(storage), { category: 'Food', month: '2026-10' });
  assert.equal(data.has('expenses'), false);
});
