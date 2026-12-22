import test from 'node:test';
import assert from 'node:assert/strict';
import { createGradebook, addStudent, addScore, average } from '../src/index.js';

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
