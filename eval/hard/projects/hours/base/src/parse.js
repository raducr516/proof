const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DECIMAL = /^\d+(\.\d+)?$/;

export function parseHours(text) {
  return DECIMAL.test(text) ? Number(text) : null;
}

// Parse one data row. Returns the entry or throws with the reason.
export function parseRow(text) {
  const fields = text.split(',').map(f => f.trim());
  if (fields.length !== 3) throw new Error(`expected 3 fields, got ${fields.length}`);
  const [date, project, raw] = fields;
  if (!DATE.test(date)) throw new Error(`invalid date "${date}"`);
  if (!project) throw new Error('missing project');
  const hours = parseHours(raw);
  if (hours === null) throw new Error(`invalid hours "${raw}"`);
  return { date, project, hours };
}

// Parse a whole CSV. Line numbers count the header as line 1.
export function parseCsv(text) {
  const lines = text.split(/\r?\n/);
  const entries = [];
  lines.slice(1).forEach((line, index) => {
    if (!line.trim()) return;
    try {
      entries.push({ line: index + 2, ...parseRow(line) });
    } catch (error) {
      throw new Error(`line ${index + 2}: ${error.message}`);
    }
  });
  return entries;
}
