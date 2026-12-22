import { HttpError } from './http.js';
import { addDays, daysLate } from './dates.js';

const LOAN_LIMIT = 2;

export const STATUSES = ['on-loan', 'held', 'available'];

const sameMember = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Data files from before the waiting list have no `waiting`.
export const waitingFor = (tool) => tool.waiting ?? [];

export function status(tool) {
  if (tool.loan) return 'on-loan';
  return waitingFor(tool).length > 0 ? 'held' : 'available';
}

/** A tool as it is shown in answers. */
export function show({ id, name, loan, ...tool }) {
  return { id, name, loan, status: status({ loan, ...tool }) };
}

export function checkOut(data, tool, { member, date, days }) {
  if (tool.loan) {
    throw new HttpError(409, tool.loan.due ? `on loan until ${tool.loan.due}` : 'on loan');
  }
  const [first] = waitingFor(tool);
  if (first && !sameMember(first, member)) throw new HttpError(409, `held for ${first}`);
  const loans = data.tools.filter((other) => other.loan && sameMember(other.loan.member, member));
  if (loans.length >= LOAN_LIMIT) throw new HttpError(409, 'loan limit reached');
  tool.loan = { member, date, due: addDays(date, days) };
  tool.waiting = waitingFor(tool).slice(1);
}

export function bringBack(tool, date) {
  if (!tool.loan) throw new HttpError(409, 'not on loan');
  if (tool.loan.date && date < tool.loan.date) {
    throw new HttpError(400, 'return date is before checkout');
  }
  const lateDays = daysLate(tool.loan.due, date);
  tool.loan = null;
  return lateDays;
}

export function joinWaiting(tool, member) {
  if (tool.loan && sameMember(tool.loan.member, member)) {
    throw new HttpError(409, 'you already have this tool');
  }
  const waiting = waitingFor(tool);
  if (waiting.some((other) => sameMember(other, member))) throw new HttpError(409, 'already waiting');
  if (status(tool) === 'available') throw new HttpError(409, 'tool is available');
  tool.waiting = [...waiting, member];
  return tool.waiting.length;
}

export function leaveWaiting(tool, member) {
  const waiting = waitingFor(tool);
  const rest = waiting.filter((other) => !sameMember(other, member));
  if (rest.length === waiting.length) throw new HttpError(404, 'not waiting');
  tool.waiting = rest;
}

export function overdue(data, date) {
  return data.tools
    .filter((tool) => tool.loan && daysLate(tool.loan.due, date) > 0)
    .map(({ id, name, loan }) => ({
      id, name, member: loan.member, due: loan.due, lateDays: daysLate(loan.due, date),
    }))
    .sort((a, b) => b.lateDays - a.lateDays || a.id - b.id);
}
