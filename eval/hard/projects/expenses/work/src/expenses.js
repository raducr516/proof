export const CATEGORIES = ['Food', 'Transport', 'Housing', 'Other'];

// Accepts "12.50" as well as "12,50".
export function parseAmount(text) {
  const value = String(text ?? '').trim().replace(',', '.');
  return value === '' ? NaN : Number(value);
}

export function validateExpense({ date, description, amount, category }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) return 'Choose a date';
  if (!description?.trim()) return 'Enter a description';
  if (Number.isNaN(amount)) return 'Enter a valid amount';
  if (!(amount > 0)) return 'Amount must be greater than 0';
  if (!CATEGORIES.includes(category)) return 'Choose a category';
  return null;
}

export function total(expenses) {
  const cents = expenses.reduce((sum, e) => sum + Math.round(e.amount * 100), 0);
  return cents / 100;
}

export function formatMoney(value) {
  return value.toFixed(2);
}
