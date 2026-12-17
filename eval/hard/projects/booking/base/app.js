import { getSlots } from './slots.js';
import { MAX_PARTY, loadBookings, saveBookings, formatBooking, validateBooking, today } from './booking.js';

const form = document.querySelector('#booking');
const message = document.querySelector('#message');
const list = document.querySelector('#bookings');
const none = document.querySelector('#none');

for (let size = 1; size <= MAX_PARTY; size++) form.partySize.add(new Option(String(size), String(size)));
form.partySize.value = '2';
form.date.min = today();

function renderTimes() {
  const slots = form.date.value ? getSlots(form.date.value, Number(form.partySize.value)) : [];
  form.time.replaceChildren(new Option('Choose a time', ''),
    ...slots.filter(s => s.free).map(s => new Option(s.time, s.time)));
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

form.partySize.addEventListener('change', renderTimes);
form.date.addEventListener('change', renderTimes);

form.addEventListener('submit', event => {
  event.preventDefault();
  const booking = {
    partySize: Number(form.partySize.value),
    date: form.date.value,
    time: form.time.value,
    name: form.fullName.value.trim(),
    phone: form.phone.value.trim(),
  };
  const error = validateBooking(booking);
  message.textContent = error ?? `Booked: ${formatBooking(booking)}`;
  message.classList.toggle('error', Boolean(error));
  if (error) return;
  saveBookings(localStorage, [...loadBookings(localStorage), booking]);
  form.reset();
  form.partySize.value = '2';
  renderTimes();
  renderBookings();
});

renderTimes();
renderBookings();
