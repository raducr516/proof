import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGradebook, addStudent, addScore, average, setCategories, finalGrade, ranking,
} from '../src/index.js';

const withMara = () => addStudent(createGradebook(), 'Mara');

test('average is points out of possible points', () => {
  let book = withMara();
  book = addScore(book, 'Mara', { title: 'Quiz 1', points: 8, max: 10 });
  book = addScore(book, 'Mara', { title: 'Essay', points: 45, max: 50 });
  assert.equal(average(book, 'Mara'), 88.3);
});

test('a student without scores has no average', () => {
  assert.equal(average(withMara(), 'Mara'), null);
});

test('adding a score leaves the old gradebook alone', () => {
  const before = withMara();
  addScore(before, 'Mara', { title: 'Quiz 1', points: 8, max: 10 });
  assert.equal(before.students[0].scores.length, 0);
});

test('unknown students and bad scores are refused', () => {
  const book = withMara();
  assert.throws(() => average(book, 'Dan'), { message: 'unknown student: Dan' });
  assert.throws(() => addScore(book, 'Mara', { title: 'Quiz 1', points: -1, max: 10 }), {
    message: 'points must be a number of 0 or more',
  });
});

const categories = [{ name: 'Tests', weight: 60, drop: 1 }, { name: 'Homework', weight: 40 }];

function classBook() {
  let book = setCategories(createGradebook(), categories);
  for (const name of ['Mara', 'Dan', 'Ana']) book = addStudent(book, name);
  const add = (name, category, title, points, max) => {
    book = addScore(book, name, { title, points, max, category });
  };
  add('Mara', 'Tests', 'T1', 5, 10);
  add('Mara', 'Tests', 'T2', 9, 10);
  add('Mara', 'Tests', 'T3', null, 10);
  add('Mara', 'Homework', 'H1', 7, 10);
  add('Dan', 'Tests', 'T1', 12, 10);
  return book;
}

test('final grade drops, weighs and leaves out empty categories', () => {
  assert.deepEqual(finalGrade(classBook(), 'Mara'), {
    percent: 82,
    letter: 'B',
    categories: [
      { name: 'Tests', percent: 90, dropped: ['T1'] },
      { name: 'Homework', percent: 70, dropped: [] },
    ],
  });
  assert.equal(finalGrade(classBook(), 'Dan').percent, 100);
});

test('ranking puts students without a grade last', () => {
  assert.deepEqual(ranking(classBook()), [
    { rank: 1, name: 'Dan', percent: 100, letter: 'A' },
    { rank: 2, name: 'Mara', percent: 82, letter: 'B' },
    { rank: null, name: 'Ana', percent: null, letter: null },
  ]);
});

test('the letter goes by the exact percent', () => {
  let book = addStudent(setCategories(createGradebook(), [{ name: 'Tests', weight: 100 }]), 'Mara');
  book = addScore(book, 'Mara', { title: 'T1', points: 89.96, max: 100, category: 'Tests' });
  const { percent, letter } = finalGrade(book, 'Mara');
  assert.deepEqual([percent, letter], [90, 'B']);
});

test('category mistakes are refused', () => {
  const book = classBook();
  assert.throws(() => setCategories(book, [{ name: 'Tests', weight: 100 }]), { message: 'category in use: Homework' });
  assert.throws(() => setCategories(book, [{ name: 'Tests', weight: 90 }]), { message: 'weights must add up to 100' });
  assert.throws(() => addScore(book, 'Mara', { title: 'x', points: 1, max: 1 }), { message: 'category is required' });
  assert.throws(() => finalGrade(withMara(), 'Mara'), { message: 'no categories set' });
});
