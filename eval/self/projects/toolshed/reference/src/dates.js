const DAY = 24 * 60 * 60 * 1000;

function toTime(date) {
  return Date.parse(`${date}T00:00:00Z`);
}

export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = toTime(value);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

export function addDays(date, days) {
  return new Date(toTime(date) + days * DAY).toISOString().slice(0, 10);
}

/** Whole days that `date` is after `due`, 0 if it is not or if there is no due date. */
export function daysLate(due, date) {
  if (!due) return 0;
  return Math.max(0, Math.round((toTime(date) - toTime(due)) / DAY));
}
