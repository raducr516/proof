import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatBooking, formatDate, validateBooking, loadBookings, saveBookings } from '../booking.js';
import { getSlots, TIMES } from '../slots.js';

const booking = { partySize: 4, date: '2026-12-19', time: '19:30', name: 'Ana Pop', phone: '0711 000 111' };

test('formatDate and formatBooking', () => {
  assert.equal(formatDate('2026-12-19'), 'Sat 19 Dec 2026');
  assert.equal(formatBooking(booking), 'Sat 19 Dec 2026, 19:30 · 4 people · Ana Pop');
  assert.equal(formatBooking({ ...booking, partySize: 1 }), 'Sat 19 Dec 2026, 19:30 · 1 person · Ana Pop');
});

test('validateBooking', () => {
  assert.equal(validateBooking(booking), null);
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
