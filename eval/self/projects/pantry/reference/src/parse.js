export function parseQuantity(text) {
  if (!/^\d*\.?\d+$/.test(text)) return null;
  const qty = Number(text);
  return qty > 0 && round2(qty) === qty ? qty : null;
}

export function round2(number) {
  return Math.round(number * 100) / 100;
}

export function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

export function today() {
  const now = new Date();
  const pad = (number) => String(number).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function sameName(a, b) {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
