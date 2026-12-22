import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export function load(file) {
  if (!existsSync(file)) return { nextId: 1, tools: [] };
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function save(file, data) {
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`);
  renameSync(temporary, file);
}
