import { findStudent } from './gradebook.js';
import { mean, round1, sum } from './stats.js';

const DEFAULT_SCALE = [
  { letter: 'A', min: 90 },
  { letter: 'B', min: 80 },
  { letter: 'C', min: 70 },
  { letter: 'D', min: 60 },
];

function letterFor(percent, scale) {
  const reached = scale.filter(({ min }) => percent >= min).sort((a, b) => b.min - a.min);
  return reached.length > 0 ? reached[0].letter : 'F';
}

/** One category for one student, or null if no score counts. */
function gradeCategory({ name, weight, drop }, scores) {
  const counting = scores
    .filter((score) => score.category === name && score.points !== null)
    .map((score) => ({ title: score.title, percent: (score.points / score.max) * 100 }));
  if (counting.length === 0) return null;
  const lowest = [...counting]
    .sort((a, b) => a.percent - b.percent)
    .slice(0, Math.min(drop, counting.length - 1));
  const kept = counting.filter((score) => !lowest.includes(score));
  return {
    name,
    weight,
    percent: Math.min(100, mean(kept.map((score) => score.percent))),
    dropped: counting.filter((score) => lowest.includes(score)).map((score) => score.title),
  };
}

function requireCategories(book) {
  if (!book.categories) throw new Error('no categories set');
}

export function finalGrade(book, name, { scale = DEFAULT_SCALE } = {}) {
  requireCategories(book);
  const { scores } = findStudent(book, name);
  const graded = book.categories
    .map((category) => gradeCategory(category, scores))
    .filter((category) => category !== null);
  if (graded.length === 0) return { percent: null, letter: null, categories: [] };

  const exact = sum(graded.map((category) => category.percent * category.weight))
    / sum(graded.map((category) => category.weight));
  return {
    percent: round1(exact),
    letter: letterFor(exact, scale),
    categories: graded.map(({ name: category, percent, dropped }) => (
      { name: category, percent: round1(percent), dropped }
    )),
  };
}

export function ranking(book, options) {
  requireCategories(book);
  const rows = book.students
    .map(({ name }) => {
      const { percent, letter } = finalGrade(book, name, options);
      return { rank: null, name, percent, letter };
    })
    .sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1) || a.name.localeCompare(b.name));
  rows.forEach((row, index) => {
    if (row.percent === null) return;
    const previous = rows[index - 1];
    row.rank = previous?.percent === row.percent ? previous.rank : index + 1;
  });
  return rows;
}
