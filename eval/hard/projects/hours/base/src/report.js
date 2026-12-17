// Hours per project, alphabetical, with exact (unrounded) sums.
export function summarize(entries) {
  const totals = new Map();
  for (const { project, hours } of entries) totals.set(project, (totals.get(project) ?? 0) + hours);
  return [...totals].map(([name, hours]) => ({ name, hours }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function total(projects) {
  return projects.reduce((sum, p) => sum + p.hours, 0);
}

const line = (name, hours) => `${name.padEnd(20)}${hours.toFixed(2).padStart(8)}`;

export function formatText(projects) {
  return [...projects.map(p => line(p.name, p.hours)), line('TOTAL', total(projects))].join('\n') + '\n';
}
