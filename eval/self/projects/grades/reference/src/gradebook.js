import { round1, sum } from './stats.js';

export function createGradebook() {
  return { students: [] };
}

export function findStudent(book, name) {
  const student = book.students.find((candidate) => candidate.name === name);
  if (!student) throw new Error(`unknown student: ${name}`);
  return student;
}

export function setCategories(book, categories) {
  const names = new Set();
  for (const { name } of categories) {
    if (names.has(name)) throw new Error(`duplicate category: ${name}`);
    names.add(name);
  }
  if (round1(sum(categories.map((category) => category.weight))) !== 100) {
    throw new Error('weights must add up to 100');
  }
  for (const score of book.students.flatMap((student) => student.scores)) {
    if (score.category === undefined) throw new Error('scores without a category');
    if (!names.has(score.category)) throw new Error(`category in use: ${score.category}`);
  }
  return {
    ...book,
    categories: categories.map(({ name, weight, drop = 0 }) => ({ name, weight, drop })),
  };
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
  if (points !== null && (!Number.isFinite(points) || points < 0)) {
    throw new Error('points must be a number of 0 or more');
  }
  if (!Number.isFinite(max) || max <= 0) {
    throw new Error('max must be a number above 0');
  }
}

function checkCategory(book, category) {
  if (category === undefined) {
    if (book.categories) throw new Error('category is required');
    return;
  }
  if (!book.categories?.some((known) => known.name === category)) {
    throw new Error(`unknown category: ${category}`);
  }
}

export function addScore(book, name, score) {
  const student = findStudent(book, name);
  checkScore(score);
  const { title, points, max, category } = score;
  checkCategory(book, category);
  const added = category === undefined ? { title, points, max } : { title, points, max, category };
  const updated = { ...student, scores: [...student.scores, added] };
  return {
    ...book,
    students: book.students.map((other) => (other === student ? updated : other)),
  };
}

/** All points a student got out of all points possible, as a percentage. Excused scores do not count. */
export function average(book, name) {
  const scores = findStudent(book, name).scores.filter((score) => score.points !== null);
  if (scores.length === 0) return null;
  const points = sum(scores.map((score) => score.points));
  const max = sum(scores.map((score) => score.max));
  return round1((points / max) * 100);
}
