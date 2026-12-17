import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatBooking, formatDate, validateBooking, loadBookings, saveBookings, stepComplete, today } from '../booking.js';
import { getSlots, TIMES } from '../slots.js';

const booking = { partySize: 4, date: '2026-12-19', time: '19:30', name: 'Ana Pop', phone: '0711 000 111' };

test('formatDate and formatBooking', () => {
  assert.equal(formatDate('2026-12-19'), 'Sat 19 Dec 2026');
  assert.equal(formatBooking(booking), 'Sat 19 Dec 2026, 19:30 · 4 people · Ana Pop');
  assert.equal(formatBooking({ ...booking, partySize: 1 }), 'Sat 19 Dec 2026, 19:30 · 1 person · Ana Pop');
});

test('validateBooking', () => {
  assert.equal(validateBooking(booking), null);
  assert.equal(validateBooking({ ...booking, partySize: 10 }), null);
  assert.equal(validateBooking({ ...booking, partySize: 11 }), 'Party size must be 1 to 10');
  assert.equal(validateBooking({ ...booking, time: '' }), 'Choose a time');
  assert.equal(validateBooking({ ...booking, phone: ' ' }), 'Enter a phone number');
});

test('bookings round-trip through storage', () => {
  const data = new Map();
  const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
  saveBookings(storage, [booking]);
  assert.deepEqual(loadBookings(storage), [booking]);
});

test('slots cover the evening and depend on the party size', () => {
  const small = getSlots('2026-12-19', 2), large = getSlots('2026-12-19', 8);
  assert.deepEqual(small.map(s => s.time), TIMES);
  assert.ok(large.filter(s => s.free).length <= small.filter(s => s.free).length);
});

test('step 1 needs a party size and a date from today on', () => {
  const day = today();
  assert.equal(stepComplete(1, { partySize: 2, date: day }), true);
  assert.equal(stepComplete(1, { partySize: 2, date: '' }), false);
  assert.equal(stepComplete(1, { partySize: 2, date: '2000-01-01' }), false);
});

test('step 2 needs a free time on the chosen evening', () => {
  const slots = [{ time: '19:00', free: true }, { time: '19:30', free: false }];
  assert.equal(stepComplete(2, { time: '19:00' }, slots), true);
  assert.equal(stepComplete(2, { time: '19:30' }, slots), false);
  assert.equal(stepComplete(2, { time: null }, slots), false);
});

test('step 3 needs name, phone and consent', () => {
  const details = { name: 'Ana', phone: '0711', consent: true };
  assert.equal(stepComplete(3, details), true);
  assert.equal(stepComplete(3, { ...details, consent: false }), false);
  assert.equal(stepComplete(3, { ...details, name: ' ' }), false);
});
