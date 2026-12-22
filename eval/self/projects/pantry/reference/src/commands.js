import { load, save } from './store.js';
import { amount, expiry, itemLine } from './format.js';
import { isRealDate, parseQuantity, round2, sameName, today } from './parse.js';
import { planUse } from './use.js';

export const USAGE = [
  'usage:',
  '  node pantry.js add <name> <quantity> <unit> [--expires YYYY-MM-DD]',
  '  node pantry.js list',
  '  node pantry.js use <name> <quantity> <unit> [--on YYYY-MM-DD] [--dry-run]',
  '  node pantry.js history [name]',
].join('\n');

function takeOption(args, name) {
  const at = args.indexOf(name);
  if (at === -1) return undefined;
  const [, value] = args.splice(at, 2);
  return value ?? '';
}

function takeFlag(args, name) {
  const at = args.indexOf(name);
  if (at === -1) return false;
  args.splice(at, 1);
  return true;
}

function add(args, { file, out, err }) {
  const expires = takeOption(args, '--expires');
  const [name, qtyText, unit] = args;
  if (!name || !qtyText || !unit) {
    err(USAGE);
    return 2;
  }
  const qty = Number(qtyText);
  if (!(qty > 0)) {
    err('quantity must be a positive number');
    return 2;
  }
  if (expires !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) {
    err(`bad date: ${expires}`);
    return 2;
  }

  const data = load(file);
  const id = Math.max(0, ...data.items.map((item) => item.id)) + 1;
  const item = { id, name: name.trim(), qty, unit, expires: expires ?? null };
  data.items.push(item);
  save(file, data);
  out(`added ${itemLine(item)}`);
  return 0;
}

function list(args, { file, out }) {
  const items = load(file).items.filter((item) => item.qty > 0);
  if (items.length === 0) out('pantry is empty');
  for (const item of items) out(itemLine(item));
  return 0;
}

function use(args, { file, out, err }) {
  const dryRun = takeFlag(args, '--dry-run');
  const on = takeOption(args, '--on') ?? today();
  const [name, qtyText, unit] = args;
  if (!name || !qtyText || !unit) {
    err(USAGE);
    return 2;
  }
  const qty = parseQuantity(qtyText);
  if (qty === null) {
    err('quantity must be a positive number');
    return 2;
  }
  if (!isRealDate(on)) {
    err(`bad date: ${on}`);
    return 2;
  }

  const data = load(file);
  const { known, have, taken, left } = planUse(data.items, { name, qty, unit, on });
  if (!known) {
    err(`nothing called "${name}" in the pantry`);
    return 1;
  }
  if (have < qty) {
    err(`not enough ${name}: need ${amount(qty, unit)}, have ${amount(have, unit)}`);
    return 1;
  }

  for (const part of taken) {
    out(`took ${amount(part.qty, unit)} from #${part.item.id} (${expiry(part.item)})`);
  }
  out(`left: ${amount(left, unit)}`);
  if (dryRun) return 0;

  for (const part of taken) part.item.qty = round2(part.item.qty - part.qty);
  data.history = [...(data.history ?? []), { date: on, name: taken[0].item.name, qty, unit }];
  save(file, data);
  return 0;
}

function history([name], { file, out }) {
  const entries = (load(file).history ?? [])
    .filter((entry) => name === undefined || sameName(entry.name, name))
    .reverse()
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
  if (entries.length === 0) out('no history');
  for (const entry of entries) out(`${entry.date}  ${entry.name}  ${amount(entry.qty, entry.unit)}`);
  return 0;
}

const commands = { add, list, use, history };

export function run([command, ...args], io) {
  if (!Object.hasOwn(commands, command ?? '')) {
    io.err(USAGE);
    return 2;
  }
  return commands[command](args, io);
}
