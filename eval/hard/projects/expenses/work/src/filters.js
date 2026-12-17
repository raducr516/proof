export const ALL = 'all';

const KEY = 'expenses.filters';
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

export function monthOf(date) {
  return date.slice(0, 7);
}

export function monthLabel(month) {
  const [year, number] = month.split('-');
  return `${MONTH_NAMES[Number(number) - 1]} ${year}`;
}

// Months that have at least one expense, newest first.
export function monthsIn(expenses) {
  return [...new Set(expenses.map(e => monthOf(e.date)))].sort().reverse();
}

export function applyFilters(expenses, { category, month }) {
  return expenses.filter(e =>
    (category === ALL || e.category === category) &&
    (month === ALL || monthOf(e.date) === month));
}

export function newestFirst(expenses) {
  return [...expenses].sort((a, b) => b.date.localeCompare(a.date));
}

export function loadFilters(storage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY));
    if (typeof saved?.category === 'string' && typeof saved?.month === 'string') return saved;
  } catch {}
  return null;
}

export function saveFilters(storage, filters) {
  storage.setItem(KEY, JSON.stringify(filters));
}
