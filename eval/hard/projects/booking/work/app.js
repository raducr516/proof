import { getSlots } from './slots.js';
import { MAX_PARTY, loadBookings, saveBookings, formatBooking, formatDate, validateBooking, stepComplete, today } from './booking.js';

const form = document.querySelector('#booking');
const fields = form.elements;
const steps = [...form.querySelectorAll('fieldset[data-step]')];
const progress = document.querySelector('#progress');
const timesEl = document.querySelector('#times');
const backButton = document.querySelector('#back');
const nextButton = document.querySelector('#next');
const confirmButton = document.querySelector('#confirm');
const done = document.querySelector('#done');
const summary = document.querySelector('#summary');
const list = document.querySelector('#bookings');
const none = document.querySelector('#none');

let step = 1;
let time = null;
let slots = [];

for (let size = 1; size <= MAX_PARTY; size++) fields.partySize.add(new Option(String(size), String(size)));

function current() {
  return {
    partySize: Number(fields.partySize.value),
    date: fields.date.value,
    time,
    name: fields.fullName.value.trim(),
    phone: fields.phone.value.trim(),
    consent: fields.consent.checked,
  };
}

function renderTimes() {
  slots = fields.date.value ? getSlots(fields.date.value, Number(fields.partySize.value)) : [];
  timesEl.replaceChildren(...slots.map(slot => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = slot.free ? 'slot' : 'slot full';
    button.dataset.time = slot.time;
    button.textContent = slot.time;
    button.setAttribute('aria-pressed', String(slot.time === time));
    if (!slot.free) {
      button.setAttribute('aria-label', `${slot.time}, fully booked`);
      button.title = 'Fully booked';
    }
    return button;
  }));
}

function renderBookings() {
  const bookings = loadBookings(localStorage);
  list.replaceChildren(...bookings.map(b => {
    const li = document.createElement('li');
    li.textContent = formatBooking(b);
    return li;
  }));
  none.hidden = bookings.length > 0;
}

function update() {
  progress.textContent = `Step ${step} of 3`;
  for (const fieldset of steps) fieldset.hidden = Number(fieldset.dataset.step) !== step;
  backButton.hidden = step === 1;
  nextButton.hidden = step === 3;
  confirmButton.hidden = step !== 3;
  const complete = stepComplete(step, current(), slots);
  nextButton.disabled = !complete;
  confirmButton.disabled = !complete;
}

function showStep(n) {
  step = n;
  if (step === 2) renderTimes();
  update();
}

function confirmBooking() {
  const booking = current();
  if (!stepComplete(3, booking, slots) || validateBooking(booking)) return;
  const { consent, ...saved } = booking;
  saveBookings(localStorage, [...loadBookings(localStorage), saved]);
  const people = saved.partySize === 1 ? '1 person' : `${saved.partySize} people`;
  summary.textContent = `Table for ${people} on ${formatDate(saved.date)} at ${saved.time}, booked for ${saved.name}.`;
  form.hidden = true;
  done.hidden = false;
  renderBookings();
}

form.addEventListener('input', update);
form.addEventListener('change', event => {
  if (event.target === fields.partySize || event.target === fields.date) time = null;
  update();
});

timesEl.addEventListener('click', event => {
  const button = event.target.closest('button[data-time]');
  if (!button) return;
  const slot = slots.find(s => s.time === button.dataset.time && s.free);
  if (!slot) return;
  time = slot.time;
  renderTimes();
  update();
});

nextButton.addEventListener('click', () => {
  if (stepComplete(step, current(), slots)) showStep(step + 1);
});
backButton.addEventListener('click', () => showStep(step - 1));
confirmButton.addEventListener('click', confirmBooking);

document.querySelector('#new-booking').addEventListener('click', () => {
  form.reset();
  fields.partySize.value = '2';
  time = null;
  done.hidden = true;
  form.hidden = false;
  showStep(1);
});

fields.partySize.value = '2';
fields.date.min = today();
renderBookings();
showStep(1);
