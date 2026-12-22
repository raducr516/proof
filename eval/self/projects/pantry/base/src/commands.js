import { load, save } from './store.js';
import { itemLine } from './format.js';

export const USAGE = [
  'usage:',
  '  node pantry.js add <name> <quantity> <unit> [--expires YYYY-MM-DD]',
  '  node pantry.js list',
].join('\n');

function takeOption(args, name) {
  const at = args.indexOf(name);
  if (at === -1) return undefined;
  const [, value] = args.splice(at, 2);
  return value ?? '';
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
  const { items } = load(file);
  if (items.length === 0) out('pantry is empty');
  for (const item of items) out(itemLine(item));
  return 0;
}

const commands = { add, list };

export function run([command, ...args], io) {
  if (!Object.hasOwn(commands, command ?? '')) {
    io.err(USAGE);
    return 2;
  }
  return commands[command](args, io);
}
