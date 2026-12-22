import { round1, sum } from './stats.js';

export function createGradebook() {
  return { students: [] };
}

function findStudent(book, name) {
  const student = book.students.find((candidate) => candidate.name === name);
  if (!student) throw new Error(`unknown student: ${name}`);
  return student;
}

export function addStudent(book, name) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new Error('student name is required');
  }
  if (book.students.some((student) => student.name === name)) {
    throw new Error(`student already exists: ${name}`);
  }
  return { ...book, students: [...book.students, { name, scores: [] }] };
}

function checkScore({ title, points, max }) {
  if (typeof title !== 'string' || title.trim() === '') {
    throw new Error('title is required');
  }
  if (!Number.isFinite(points) || points < 0) {
    throw new Error('points must be a number of 0 or more');
  }
  if (!Number.isFinite(max) || max <= 0) {
    throw new Error('max must be a number above 0');
  }
}

export function addScore(book, name, score) {
  const student = findStudent(book, name);
  checkScore(score);
  const { title, points, max } = score;
  const updated = { ...student, scores: [...student.scores, { title, points, max }] };
  return {
    ...book,
    students: book.students.map((other) => (other === student ? updated : other)),
  };
}

/** All points a student got out of all points possible, as a percentage. */
export function average(book, name) {
  const { scores } = findStudent(book, name);
  if (scores.length === 0) return null;
  const points = sum(scores.map((score) => score.points));
  const max = sum(scores.map((score) => score.max));
  return round1((points / max) * 100);
}
