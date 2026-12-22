import { round2, sameName } from './parse.js';

function byExpiry(a, b) {
  if (a.expires === b.expires) return 0;
  if (!a.expires) return 1;
  if (!b.expires) return -1;
  return a.expires < b.expires ? -1 : 1;
}

/**
 * Works out which batches a quantity comes from, without changing them.
 * `known` says whether any batch has the name at all.
 */
export function planUse(items, { name, qty, unit, on }) {
  const named = items.filter((item) => sameName(item.name, name));
  const usable = named
    .filter((item) => item.unit === unit && item.qty > 0 && (!item.expires || item.expires >= on))
    .sort(byExpiry);
  const have = round2(usable.reduce((total, item) => total + item.qty, 0));
  const taken = [];
  let need = qty;
  for (const item of usable) {
    if (need <= 0) break;
    const part = Math.min(need, item.qty);
    taken.push({ item, qty: round2(part) });
    need = round2(need - part);
  }
  return { known: named.length > 0, have, taken, left: round2(have - qty) };
}
