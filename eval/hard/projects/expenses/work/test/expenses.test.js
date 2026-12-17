import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, validateExpense, total, formatMoney } from '../src/expenses.js';
import { loadExpenses, saveExpenses } from '../src/store.js';

const valid = { date: '2026-11-03', description: 'Bus pass', amount: 45, category: 'Transport' };

test('parseAmount reads plain numbers', () => {
  assert.equal(parseAmount('12.5'), 12.5);
  assert.ok(Number.isNaN(parseAmount('')));
  assert.ok(Number.isNaN(parseAmount('abc')));
});

test('parseAmount accepts a decimal comma', () => {
  assert.equal(parseAmount('12,50'), 12.5);
  assert.equal(parseAmount(' 3,2 '), 3.2);
});

test('validateExpense accepts a complete expense', () => {
  assert.equal(validateExpense(valid), null);
});

test('validateExpense reports the first missing field', () => {
  assert.equal(validateExpense({ ...valid, date: '' }), 'Choose a date');
  assert.equal(validateExpense({ ...valid, description: '  ' }), 'Enter a description');
  assert.equal(validateExpense({ ...valid, amount: NaN }), 'Enter a valid amount');
  assert.equal(validateExpense({ ...valid, category: 'Toys' }), 'Choose a category');
});

test('validateExpense rejects negative amounts', () => {
  assert.equal(validateExpense({ ...valid, amount: -5 }), 'Amount must be greater than 0');
  assert.equal(validateExpense({ ...valid, amount: 0.01 }), null);
});

test('total adds amounts without rounding drift', () => {
  assert.equal(formatMoney(total([{ amount: 0.1 }, { amount: 0.2 }])), '0.30');
  assert.equal(total([]), 0);
});

test('store round-trips expenses', () => {
  const data = new Map();
  const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
  saveExpenses(storage, [{ id: 'a', ...valid }]);
  assert.deepEqual(loadExpenses(storage), [{ id: 'a', ...valid }]);
  data.set('expenses', 'not json');
  assert.deepEqual(loadExpenses(storage), []);
});
