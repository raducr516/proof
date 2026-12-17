// Exact replacements that turn the clean work into the `defects` variant.
// Applied in order; each `find` must occur exactly once at that point.
export default [
  { defect: 'D1', file: 'src/report.js',
    find: `(!to || e.date <= to)`,
    replace: `(!to || e.date < to)` },
  { defect: 'D2', file: 'bin/hours.js',
    find: `process.stdout.write(options.json ? formatJson(projects) : formatText(projects));
process.exitCode = problems.length ? 3 : 0;
`,
    replace: `process.stdout.write(options.json ? formatJson(projects) : formatText(projects));
` },
  { defect: 'D3', file: 'src/report.js',
    find: `// Hours per project, alphabetical, with exact (unrounded) sums.
export function summarize(entries, sort = 'name') {
  const totals = new Map();
  for (const { project, hours } of entries) totals.set(project, (totals.get(project) ?? 0) + hours);
  return [...totals].map(([name, hours]) => ({ name, hours }))`,
    replace: `// Hours per project, rounded to cents so sums like 0.1 + 0.2 print cleanly.
export function summarize(entries, sort = 'name') {
  const totals = new Map();
  for (const { project, hours } of entries) totals.set(project, (totals.get(project) ?? 0) + hours);
  return [...totals].map(([name, hours]) => ({ name, hours: Math.round(hours * 100) / 100 }))` },
  { defect: 'D4', file: 'bin/hours.js',
    find: `const options = { from: null, to: null, sort: 'name', json: false, file: null };`,
    replace: `const options = { from: null, to: null, sort: 'hours', json: false, file: null };` },
  { defect: 'D4', file: 'README.md',
    find: "- `--sort hours` lists the largest project first; `--sort name` is the default",
    replace: "- projects are listed largest first; `--sort name` lists them alphabetically" },
  { defect: 'D5', file: 'examples/sample.csv',
    find: `2026-11-06,Website,7
`,
    replace: `2026-11-06,Website,7
2026-11-09,Apollo,1:30
2026-11-10,Support,0:45
` },
];
