// Exact replacements that turn the clean work into the `defects` variant.
// Each `find` must occur exactly once in the clean file.
export default [
  { defect: 'D1', file: 'src/app.js',
    find: `  saveExpenses(localStorage, expenses);
  stopEditing();
  render();
});`,
    replace: `  saveExpenses(localStorage, expenses);
  form.reset();
  submitButton.textContent = 'Add expense';
  cancelButton.hidden = true;
  form.classList.remove('editing');
  render();
});` },
  { defect: 'D2', file: 'src/app.js',
    find: `for (const select of [categoryFilter, monthFilter]) {
  select.addEventListener('change', () => {
    saveFilters(localStorage, currentFilters());
    render();
  });
}`,
    replace: `monthFilter.addEventListener('change', () => {
  saveFilters(localStorage, currentFilters());
  render();
});
categoryFilter.addEventListener('change', render);` },
  { defect: 'D3', file: 'src/expenses.js',
    find: `  if (!(amount > 0)) return 'Amount must be greater than 0';`,
    replace: `  if (amount < 0) return 'Amount must be greater than 0';` },
  { defect: 'D4', file: 'src/app.js',
    find: `const saved = loadFilters(localStorage) ?? { category: ALL, month: ALL };`,
    replace: `const saved = loadFilters(localStorage) ?? { category: ALL, month: monthsIn(expenses)[0] ?? ALL };` },
];
