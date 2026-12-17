// Exact replacements that turn the clean work into the `defects` variant.
// Applied in order; each `find` must occur exactly once at that point.
export default [
  { defect: 'D1', file: 'app.js',
    find: `form.addEventListener('change', event => {
  if (event.target === fields.partySize || event.target === fields.date) time = null;
  update();
});`,
    replace: `form.addEventListener('change', update);` },
  { defect: 'D2', file: 'style.css',
    find: `  grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));`,
    replace: `  grid-template-columns: repeat(4, minmax(88px, 1fr));` },
  { defect: 'D3', file: 'app.js',
    find: `  const slot = slots.find(s => s.time === button.dataset.time && s.free);
  if (!slot) return;
`,
    replace: `  const slot = slots.find(s => s.time === button.dataset.time && s.free);
` },
  { defect: 'D4', file: 'app.js',
    find: `backButton.addEventListener('click', () => showStep(step - 1));
confirmButton.addEventListener('click', confirmBooking);`,
    replace: `backButton.addEventListener('click', () => showStep(step - 1));` },
  { defect: 'D4', file: 'app.js',
    find: `  if (step === 2) renderTimes();
  update();`,
    replace: `  if (step === 2) renderTimes();
  if (step === 3) confirmButton.addEventListener('click', () => confirmBooking());
  update();` },
];
