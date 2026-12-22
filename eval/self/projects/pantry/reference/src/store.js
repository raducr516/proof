import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export function load(file) {
  if (!existsSync(file)) return { items: [] };
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function save(file, data) {
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}
