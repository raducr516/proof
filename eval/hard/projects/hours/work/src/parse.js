const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DECIMAL = /^\d+(\.\d+)?$/;
const CLOCK = /^(\d+):([0-5]\d)$/;

// "2.5" or "2:30" (hours and minutes); null when neither.
export function parseHours(text) {
  if (DECIMAL.test(text)) return Number(text);
  const clock = CLOCK.exec(text);
  return clock ? Number(clock[1]) + Number(clock[2]) / 60 : null;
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
  const { entries, problems } = readEntries(text);
  if (problems.length) throw new Error(problems[0]);
  return entries;
}

// Like parseCsv, but collects unreadable rows as "line N: reason" instead of throwing.
export function readEntries(text) {
  const entries = [], problems = [];
  text.split(/\r?\n/).slice(1).forEach((line, index) => {
    if (!line.trim()) return;
    try {
      entries.push({ line: index + 2, ...parseRow(line) });
    } catch (error) {
      problems.push(`line ${index + 2}: ${error.message}`);
    }
  });
  return { entries, problems };
}

// A real calendar date written as YYYY-MM-DD.
export function isDate(text) {
  if (!DATE.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}
