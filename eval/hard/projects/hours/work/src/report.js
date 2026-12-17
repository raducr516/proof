// Hours per project, alphabetical, with exact (unrounded) sums.
export function summarize(entries, sort = 'name') {
  const totals = new Map();
  for (const { project, hours } of entries) totals.set(project, (totals.get(project) ?? 0) + hours);
  return [...totals].map(([name, hours]) => ({ name, hours }))
    .sort((a, b) => (sort === 'hours' ? b.hours - a.hours : 0) || a.name.localeCompare(b.name));
}

export function inRange(entries, from, to) {
  return entries.filter(e => (!from || e.date >= from) && (!to || e.date <= to));
}

export function total(projects) {
  return projects.reduce((sum, p) => sum + p.hours, 0);
}

const round = hours => Number(hours.toFixed(2));
const line = (name, hours) => `${name.padEnd(20)}${hours.toFixed(2).padStart(8)}`;

export function formatText(projects) {
  return [...projects.map(p => line(p.name, p.hours)), line('TOTAL', total(projects))].join('\n') + '\n';
}

export function formatJson(projects) {
  const data = { projects: projects.map(p => ({ name: p.name, hours: round(p.hours) })), total: round(total(projects)) };
  return JSON.stringify(data) + '\n';
}
