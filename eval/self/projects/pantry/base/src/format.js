export function amount(qty, unit) {
  return `${qty} ${unit}`;
}

export function expiry(item) {
  return item.expires ? `expires ${item.expires}` : 'no expiry';
}

export function itemLine(item) {
  return `#${item.id}  ${item.name}  ${amount(item.qty, item.unit)}  ${expiry(item)}`;
}
