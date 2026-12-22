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

Mistakes such as an unknown student throw an `Error` with a readable message.

`src/index.js` is the public interface, `src/gradebook.js` has the functions and `src/stats.js` the arithmetic. Run the tests with `npm test`.
