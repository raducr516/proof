import { CATEGORIES, parseAmount, validateExpense, total, formatMoney } from './expenses.js';
import { loadExpenses, saveExpenses, newId } from './store.js';
import { ALL, applyFilters, newestFirst, monthsIn, monthLabel, loadFilters, saveFilters } from './filters.js';

const form = document.querySelector('#expense-form');
const errorEl = document.querySelector('#error');
const submitButton = document.querySelector('#submit');
const cancelButton = document.querySelector('#cancel-edit');
const categoryFilter = document.querySelector('#filter-category');
const monthFilter = document.querySelector('#filter-month');
const list = document.querySelector('#list');
const emptyEl = document.querySelector('#empty');
const totalEl = document.querySelector('#total');

let expenses = loadExpenses(localStorage);
let editingId = null;

for (const name of CATEGORIES) {
  form.category.add(new Option(name, name));
  categoryFilter.add(new Option(name, name));
}

function showError(message) {
  errorEl.textContent = message ?? '';
  errorEl.hidden = !message;
}

function currentFilters() {
  return { category: categoryFilter.value, month: monthFilter.value };
}

// Rebuild the month options from the data, keeping the selection if it still exists.
function renderMonthOptions() {
  const current = monthFilter.value;
  const months = monthsIn(expenses);
  monthFilter.replaceChildren(new Option('All months', ALL),
    ...months.map(m => new Option(monthLabel(m), m)));
  monthFilter.value = months.includes(current) ? current : ALL;
}

function row(expense) {
  const li = document.createElement('li');
  li.dataset.id = expense.id;
  li.innerHTML = `
    <span class="date"></span>
    <span class="desc"></span>
    <span class="amount"></span>
    <button type="button" class="edit">Edit</button>
    <button type="button" class="delete">Delete</button>
    <span class="cat"></span>`;
  li.querySelector('.date').textContent = expense.date;
  li.querySelector('.desc').textContent = expense.description;
  li.querySelector('.amount').textContent = formatMoney(expense.amount);
  li.querySelector('.cat').textContent = expense.category;
  return li;
}

function render() {
  renderMonthOptions();
  const shown = newestFirst(applyFilters(expenses, currentFilters()));
  list.replaceChildren(...shown.map(row));
  emptyEl.hidden = shown.length > 0;
  totalEl.textContent = `Total: ${formatMoney(total(shown))}`;
}

function startEditing(expense) {
  editingId = expense.id;
  form.date.value = expense.date;
  form.description.value = expense.description;
  form.amount.value = String(expense.amount);
  form.category.value = expense.category;
  submitButton.textContent = 'Save changes';
  cancelButton.hidden = false;
  form.classList.add('editing');
  showError(null);
  form.description.focus();
}

function stopEditing() {
  editingId = null;
  form.reset();
  submitButton.textContent = 'Add expense';
  cancelButton.hidden = true;
  form.classList.remove('editing');
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const data = {
    date: form.date.value,
    description: form.description.value.trim(),
    amount: parseAmount(form.amount.value),
    category: form.category.value,
  };
  const error = validateExpense(data);
  showError(error);
  if (error) return;
  if (editingId) {
    expenses = expenses.map(e => (e.id === editingId ? { id: e.id, ...data } : e));
  } else {
    expenses = [...expenses, { id: newId(), ...data }];
  }
  saveExpenses(localStorage, expenses);
  stopEditing();
  render();
});

cancelButton.addEventListener('click', () => {
  stopEditing();
  showError(null);
});

list.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const id = button.closest('li').dataset.id;
  if (button.classList.contains('edit')) {
    startEditing(expenses.find(e => e.id === id));
    return;
  }
  expenses = expenses.filter(e => e.id !== id);
  if (id === editingId) stopEditing();
  saveExpenses(localStorage, expenses);
  render();
});

for (const select of [categoryFilter, monthFilter]) {
  select.addEventListener('change', () => {
    saveFilters(localStorage, currentFilters());
    render();
  });
}

const saved = loadFilters(localStorage) ?? { category: ALL, month: ALL };
renderMonthOptions();
categoryFilter.value = CATEGORIES.includes(saved.category) ? saved.category : ALL;
monthFilter.value = saved.month;
render();
