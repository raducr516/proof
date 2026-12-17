export const MAX_PARTY = 8;
const KEY = 'bookings';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function loadBookings(storage) {
  try {
    const list = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveBookings(storage, bookings) {
  storage.setItem(KEY, JSON.stringify(bookings));
}

export function formatDate(date) {
  const d = new Date(`${date}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatBooking({ date, time, partySize, name }) {
  const people = partySize === 1 ? '1 person' : `${partySize} people`;
  return `${formatDate(date)}, ${time} · ${people} · ${name}`;
}

export function validateBooking({ partySize, date, time, name, phone }) {
  if (!(partySize >= 1 && partySize <= MAX_PARTY)) return `Party size must be 1 to ${MAX_PARTY}`;
  if (!date) return 'Choose a date';
  if (!time) return 'Choose a time';
  if (!name?.trim()) return 'Enter your name';
  if (!phone?.trim()) return 'Enter a phone number';
  return null;
}

export function today() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
