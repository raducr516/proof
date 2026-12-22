function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

function parseDate(text) {
  if (!isRealDate(text)) throw new Error(`bad date: ${text}`);
  return text;
}

function parseCount(text) {
  if (!/^\d+$/.test(text) || Number(text) < 1) throw new Error(`bad form: ${text}`);
  return Number(text);
}

function parseDeduction(text) {
  const match = /^(.+)=(\d+)$/.exec(text);
  if (!match || Number(match[2]) < 1) throw new Error(`bad deduction: ${text}`);
  return { team: match[1].trim(), points: Number(match[2]) };
}

export function parseOptions(args) {
  const options = { deductions: [], json: false };
  for (let index = 0; index < args.length; index += 1) {
    const name = args[index];
    if (name === '--json') {
      options.json = true;
      continue;
    }
    index += 1;
    const value = args[index] ?? '';
    if (name === '--until') options.until = parseDate(value);
    else if (name === '--form') options.form = parseCount(value);
    else if (name === '--deduct') options.deductions.push(parseDeduction(value));
    else if (name === '--team') options.team = value.trim();
    else throw new Error(`unknown option: ${name}`);
  }
  return options;
}
