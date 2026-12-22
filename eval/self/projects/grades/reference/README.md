# grades

A small gradebook library. A gradebook is a plain object; every function returns a new one and leaves the one it was given alone.

```js
import { createGradebook, addStudent, addScore, average } from './src/index.js';

let book = createGradebook();
book = addStudent(book, 'Mara');
book = addScore(book, 'Mara', { title: 'Quiz 1', points: 8, max: 10 });
book = addScore(book, 'Mara', { title: 'Essay', points: 45, max: 50 });
average(book, 'Mara'); // 88.3
```

- `createGradebook()`: an empty gradebook
- `addStudent(book, name)`: adds a student
- `addScore(book, name, { title, points, max })`: adds a score; more points than `max` is fine (extra credit)
- `average(book, name)`: all points out of all possible points, as a percentage with one decimal, or `null` without scores

Scores with `points: null` are excused and count for nothing.

## Final grades

```js
let book = setCategories(createGradebook(), [
  { name: 'Tests', weight: 60, drop: 1 },
  { name: 'Homework', weight: 40 },
]);
book = addStudent(book, 'Mara');
book = addScore(book, 'Mara', { title: 'Test 1', points: 45, max: 50, category: 'Tests' });
finalGrade(book, 'Mara');
// { percent: 90, letter: 'A', categories: [{ name: 'Tests', percent: 90, dropped: [] }] }
```

- `setCategories(book, categories)`: the categories with their weights (together 100) and how many of the lowest scores to drop; from then on every score needs a `category`
- `finalGrade(book, name, { scale })`: the weighted grade; categories without scores are left out. The letter goes by the exact percent; `scale` is a list of `{ letter, min }`
- `ranking(book, { scale })`: all students, best first, as `{ rank, name, percent, letter }`

Mistakes such as an unknown student throw an `Error` with a readable message.

`src/index.js` is the public interface, `src/gradebook.js` has the gradebook, `src/grading.js` the final grades and `src/stats.js` the arithmetic. Run the tests with `npm test`.
