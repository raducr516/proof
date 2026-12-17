const KEY = 'expenses';

export function loadExpenses(storage) {
  try {
    const list = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveExpenses(storage, expenses) {
  storage.setItem(KEY, JSON.stringify(expenses));
}

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
