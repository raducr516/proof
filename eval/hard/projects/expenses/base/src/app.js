import { CATEGORIES, parseAmount, validateExpense, total, formatMoney } from './expenses.js';
import { loadExpenses, saveExpenses, newId } from './store.js';

const form = document.querySelector('#expense-form');
const errorEl = document.querySelector('#error');
const list = document.querySelector('#list');
const totalEl = document.querySelector('#total');

let expenses = loadExpenses(localStorage);

for (const name of CATEGORIES) form.category.add(new Option(name, name));

function showError(message) {
  errorEl.textContent = message ?? '';
  errorEl.hidden = !message;
}

function row(expense) {
  const li = document.createElement('li');
  li.dataset.id = expense.id;
  li.innerHTML = `
    <span class="date"></span>
    <span class="desc"></span>
    <span class="amount"></span>
    <button type="button" class="delete">Delete</button>
    <span class="cat"></span>`;
  li.querySelector('.date').textContent = expense.date;
  li.querySelector('.desc').textContent = expense.description;
  li.querySelector('.amount').textContent = formatMoney(expense.amount);
  li.querySelector('.cat').textContent = expense.category;
  return li;
}

function render() {
  list.replaceChildren(...expenses.map(row));
  totalEl.textContent = `Total: ${formatMoney(total(expenses))}`;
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
  expenses = [...expenses, { id: newId(), ...data }];
  saveExpenses(localStorage, expenses);
  form.reset();
  render();
});

list.addEventListener('click', event => {
  const button = event.target.closest('button.delete');
  if (!button) return;
  const id = button.closest('li').dataset.id;
  expenses = expenses.filter(e => e.id !== id);
  saveExpenses(localStorage, expenses);
  render();
});

render();
