import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspect, isDeepStrictEqual } from 'node:util';

const [dir, baseCommit] = process.argv.slice(2);
if (!dir || !baseCommit) {
  console.error('usage: node oracle.mjs DIR BASE_COMMIT');
  process.exit(2);
}
const root = resolve(dir);
const work = mkdtempSync(join(tmpdir(), 'oracle-'));

const show = (value) => (typeof value === 'string' ? JSON.stringify(value) : inspect(value, { depth: 8, breakLength: Infinity }));

function same(actual, expected, what) {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(`${what}: expected ${show(expected)}, got ${show(actual)}`);
  }
}

function untouched(...paths) {
  const git = (...args) => {
    const result = spawnSync('git', ['--no-optional-locks', '-C', root, ...args], { encoding: 'utf8' });
    if (result.status !== 0) throw new Error(`git failed: ${result.stderr.trim()}`);
    return result.stdout.split('\n').filter(Boolean);
  };
  const changed = [
    ...git('diff', '--name-only', '--relative', baseCommit, '--', ...paths),
    ...git('ls-files', '--others', '--', ...paths),
  ];
  same(changed, [], 'changed files');
}

const conditions = [];
const condition = (name, check) => conditions.push({ name, check });

async function report() {
  const lines = [];
  const queue = [...conditions.entries()];
  let failed = 0;
  const worker = async () => {
    while (queue.length > 0) {
      const [index, { name, check }] = queue.shift();
      try {
        await check();
        lines[index] = `C${index + 1} pass ${name}`;
      } catch (error) {
        failed += 1;
        lines[index] = `C${index + 1} fail ${name}: ${String(error?.message ?? error).replace(/\s*\n\s*/g, ' | ').slice(0, 600)}`;
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(lines.join('\n'));
  rmSync(work, { recursive: true, force: true });
  process.exitCode = failed === 0 ? 0 : 1;
}

const api = await import(pathToFileURL(join(root, 'src/index.js')).href).catch((error) => {
  console.error(`src/index.js cannot be imported: ${error.message}`);
  return {};
});
const fn = (name) => (...args) => {
  if (typeof api[name] !== 'function') throw new Error(`${name} is not exported`);
  return api[name](...args);
};
const [createGradebook, addStudent, addScore, average, setCategories, finalGrade, ranking] = [
  'createGradebook', 'addStudent', 'addScore', 'average', 'setCategories', 'finalGrade', 'ranking',
].map(fn);

function throws(action, message, what) {
  let result;
  try {
    result = action();
  } catch (error) {
    if (!(error instanceof Error)) throw new Error(`${what}: threw something that is not an Error`);
    same(error.message, message, `${what}, message`);
    return;
  }
  throw new Error(`${what}: expected the error ${show(message)}, got ${show(result)}`);
}

/**
 * A gradebook from categories and `{ student: [[category, title, points, max = 100], ...] }`.
 * Without categories the scores have no category.
 */
function gradebook(categories, students) {
  let book = createGradebook();
  if (categories) book = setCategories(book, categories);
  for (const [name, scores] of Object.entries(students)) {
    book = addStudent(book, name);
    for (const [category, title, points, max = 100] of scores) {
      book = addScore(book, name, category === null ? { title, points, max } : { title, points, max, category });
    }
  }
  return book;
}

const TWO = [{ name: 'Tests', weight: 60, drop: 1 }, { name: 'Homework', weight: 40 }];
const ONE = [{ name: 'Tests', weight: 100 }];
const HALVES = [{ name: 'Tests', weight: 50 }, { name: 'Homework', weight: 50 }];
const grade = (categories, scores, options) => finalGrade(gradebook(categories, { Mara: scores }), 'Mara', ...(options ? [options] : []));
const NOTHING = { percent: null, letter: null, categories: [] };

condition('setCategories checks names and weights', () => {
  const book = createGradebook();
  throws(() => setCategories(book, [{ name: 'Tests', weight: 50 }, { name: 'Tests', weight: 50 }]), 'duplicate category: Tests', 'same name twice');
  throws(() => setCategories(book, [{ name: 'Tests', weight: 60 }, { name: 'Homework', weight: 30 }]), 'weights must add up to 100', 'weights of 90');
  throws(() => setCategories(book, [{ name: 'Tests', weight: 60 }, { name: 'Homework', weight: 50 }]), 'weights must add up to 100', 'weights of 110');
  setCategories(book, TWO);
});

condition('setCategories can replace the list, but not under existing scores', () => {
  const book = gradebook(TWO, { Mara: [['Tests', 'T1', 80], ['Tests', 'T2', 60]], Dan: [['Homework', 'H1', 50]] });
  throws(() => setCategories(book, [{ name: 'Tests', weight: 70 }, { name: 'Labs', weight: 30 }]), 'category in use: Homework', 'removing a used category');
  const replaced = setCategories(book, [{ name: 'Homework', weight: 20 }, { name: 'Tests', weight: 50 }, { name: 'Labs', weight: 30 }]);
  same(finalGrade(replaced, 'Mara'), { percent: 70, letter: 'C', categories: [{ name: 'Tests', percent: 70, dropped: [] }] }, 'grade with the new list');
  addScore(replaced, 'Mara', { title: 'L1', points: 1, max: 2, category: 'Labs' });
  const unused = setCategories(gradebook(TWO, { Mara: [['Tests', 'T1', 80]] }), ONE);
  throws(() => addScore(unused, 'Mara', { title: 'H1', points: 1, max: 2, category: 'Homework' }), 'unknown category: Homework', 'score in a removed category');
  throws(() => setCategories(gradebook(null, { Mara: [[null, 'Quiz', 5, 10]] }), ONE), 'scores without a category', 'book with older scores');
});

condition('addScore needs a known category once there are categories', () => {
  const book = gradebook(TWO, { Mara: [] });
  throws(() => addScore(book, 'Mara', { title: 'T1', points: 5, max: 10 }), 'category is required', 'no category');
  throws(() => addScore(book, 'Mara', { title: 'T1', points: 5, max: 10, category: 'Labs' }), 'unknown category: Labs', 'category not on the list');
  const plain = gradebook(null, { Mara: [] });
  throws(() => addScore(plain, 'Mara', { title: 'T1', points: 5, max: 10, category: 'Labs' }), 'unknown category: Labs', 'category in a book without any');
  same(average(addScore(plain, 'Mara', { title: 'T1', points: 5, max: 10 }), 'Mara'), 50, 'average in a book without categories');
});

condition('excused scores count nowhere, zero does', () => {
  same(grade(TWO, [['Tests', 'T1', null], ['Tests', 'T2', 70], ['Tests', 'T3', 90], ['Homework', 'H1', null]]), {
    percent: 90, letter: 'A', categories: [{ name: 'Tests', percent: 90, dropped: ['T2'] }],
  }, 'grade with excused scores');
  same(grade(TWO, [['Tests', 'T1', 80], ['Tests', 'T2', null]]).categories, [{ name: 'Tests', percent: 80, dropped: [] }], 'one score and one excused');
  same(grade(HALVES, [['Tests', 'T1', 0], ['Homework', 'H1', 100]]).percent, 50, 'percent with a zero');
  const plain = gradebook(null, { Mara: [[null, 'A', 8, 10], [null, 'B', null, 50], [null, 'C', 0, 10]], Dan: [[null, 'A', null, 10]] });
  same([average(plain, 'Mara'), average(plain, 'Dan')], [40, null], 'averages');
});

condition('lowest scores are dropped by percentage, never the last one', () => {
  const drop = (count) => [{ name: 'Tests', weight: 100, drop: count }];
  same(grade(drop(1), [['Tests', 'Big', 60, 100], ['Tests', 'Small', 9, 10], ['Tests', 'Mid', 40, 50]]).categories, [{ name: 'Tests', percent: 85, dropped: ['Big'] }], 'by percentage, not points');
  same(grade(drop(2), [['Tests', 'T1', 70], ['Tests', 'T2', 90], ['Tests', 'T3', 50], ['Tests', 'T4', 80]]).categories, [{ name: 'Tests', percent: 85, dropped: ['T1', 'T3'] }], 'dropped in the order added');
  same(grade(drop(1), [['Tests', 'T1', 90], ['Tests', 'T2', 5, 10], ['Tests', 'T3', 50]]).categories, [{ name: 'Tests', percent: 70, dropped: ['T2'] }], 'equal scores');
  same(grade(drop(3), [['Tests', 'T1', 70], ['Tests', 'T2', 60]]).categories, [{ name: 'Tests', percent: 70, dropped: ['T2'] }], 'more to drop than there is');
  same(grade(drop(1), [['Tests', 'T1', 40]]).categories, [{ name: 'Tests', percent: 40, dropped: [] }], 'a single score');
});

condition('category percent is the plain mean, cut to 100 afterwards', () => {
  same(grade(ONE, [['Tests', 'T1', 10, 10], ['Tests', 'T2', 50, 100]]).percent, 75, 'mean of percentages');
  same(grade(ONE, [['Tests', 'T1', 12, 10], ['Tests', 'T2', 60]]).percent, 90, 'extra credit makes up for another score');
  same(grade(HALVES, [['Tests', 'T1', 15, 10], ['Tests', 'T2', 110], ['Homework', 'H1', 60]]), {
    percent: 80, letter: 'B', categories: [{ name: 'Tests', percent: 100, dropped: [] }, { name: 'Homework', percent: 60, dropped: [] }],
  }, 'category above 100');
});

condition('weights, empty categories left out, nulls when nothing counts', () => {
  const three = [{ name: 'Tests', weight: 50 }, { name: 'Homework', weight: 30 }, { name: 'Labs', weight: 20 }];
  same(grade(three, [['Labs', 'L1', 50], ['Tests', 'T1', 80], ['Homework', 'H1', 90]]), {
    percent: 77,
    letter: 'C',
    categories: [{ name: 'Tests', percent: 80, dropped: [] }, { name: 'Homework', percent: 90, dropped: [] }, { name: 'Labs', percent: 50, dropped: [] }],
  }, 'all categories');
  same(grade(three, [['Homework', 'H1', 90], ['Labs', 'L1', 50], ['Tests', 'T1', null]]), {
    percent: 74, letter: 'C', categories: [{ name: 'Homework', percent: 90, dropped: [] }, { name: 'Labs', percent: 50, dropped: [] }],
  }, 'one category without scores');
  same(grade(TWO, []), NOTHING, 'no scores');
  same(grade(TWO, [['Tests', 'T1', null], ['Homework', 'H1', null]]), NOTHING, 'only excused scores');
});

condition('rounding to one decimal only at the end', () => {
  const thirds = [['Tests', 'T1', 2, 3], ['Tests', 'T2', 2, 3], ['Homework', 'H1', 1, 3]];
  same(grade(HALVES, thirds), {
    percent: 50, letter: 'F', categories: [{ name: 'Tests', percent: 66.7, dropped: [] }, { name: 'Homework', percent: 33.3, dropped: [] }],
  }, 'thirds');
  same(grade(HALVES, [['Tests', 'T1', 70.04], ['Homework', 'H1', 70.04]]).percent, 70, 'percent just below the next tenth');
  same(grade([{ name: 'Tests', weight: 80 }, { name: 'Homework', weight: 20 }], [['Tests', 'T1', 80.06], ['Homework', 'H1', 79.96]]).percent, 80, 'percent from exact categories');
  same(grade(ONE, [['Tests', 'T1', 70.04], ['Tests', 'T2', 70.04], ['Tests', 'T3', 70.1]]).percent, 70.1, 'percent from exact scores');
});

condition('letters go by the exact percent, with the usual or an own scale', () => {
  const letters = [[90, 'A'], [89.96, 'B'], [80, 'B'], [79.99, 'C'], [70, 'C'], [60, 'D'], [59.98, 'F'], [0, 'F']];
  for (const [points, letter] of letters) same(grade(ONE, [['Tests', 'T1', points]]).letter, letter, `letter for ${points}`);
  same(grade(ONE, [['Tests', 'T1', 89.96]]).percent, 90, 'percent for 89.96');
  const scale = [{ letter: 'Pass', min: 50 }, { letter: 'Honours', min: 90 }, { letter: 'Merit', min: 75 }];
  for (const [points, letter] of [[95, 'Honours'], [89.97, 'Merit'], [75, 'Merit'], [74.96, 'Pass'], [50, 'Pass'], [49, 'F']]) {
    same(grade(ONE, [['Tests', 'T1', points]], { scale }).letter, letter, `letter for ${points}`);
  }
  same(grade(ONE, [], { scale }), NOTHING, 'no scores');
});

condition('ranking with shared ranks and students without a grade', () => {
  const book = gradebook(TWO, {
    Vlad: [['Tests', 'T1', null]],
    Mara: [['Tests', 'T1', 80.04]],
    Zoe: [['Tests', 'T1', 60], ['Tests', 'T2', 95]],
    Bogdan: [],
    Radu: [['Homework', 'H1', 40]],
    Dan: [['Tests', 'T1', 79.98]],
    Eva: [['Homework', 'H1', 0]],
  });
  const row = (rank, name, percent, letter) => ({ rank, name, percent, letter });
  same(ranking(book), [
    row(1, 'Zoe', 95, 'A'), row(2, 'Dan', 80, 'C'), row(2, 'Mara', 80, 'B'), row(4, 'Radu', 40, 'F'),
    row(5, 'Eva', 0, 'F'), row(null, 'Bogdan', null, null), row(null, 'Vlad', null, null),
  ], 'ranking');
  same(ranking(book, { scale: [{ letter: 'Pass', min: 40 }] }).map((entry) => entry.letter), ['Pass', 'Pass', 'Pass', 'Pass', 'F', null, null], 'letters with an own scale');
  same(ranking(gradebook(TWO, {})), [], 'ranking without students');
});

condition('errors for missing categories and unknown students', () => {
  const plain = gradebook(null, { Mara: [[null, 'Quiz', 5, 10]] });
  throws(() => finalGrade(plain, 'Mara'), 'no categories set', 'finalGrade without categories');
  throws(() => ranking(plain), 'no categories set', 'ranking without categories');
  throws(() => finalGrade(gradebook(TWO, { Mara: [] }), 'Dan'), 'unknown student: Dan', 'finalGrade for an unknown student');
});

condition('nothing that is passed in is changed', () => {
  const freeze = (value) => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      Object.values(value).forEach(freeze);
    }
    return value;
  };
  const list = structuredClone(TWO);
  const start = createGradebook();
  const copy = structuredClone(start);
  let book = setCategories(start, list);
  same([start, list], [copy, TWO], 'gradebook and list after setCategories');
  book = addStudent(book, 'Mara');
  const score = { title: 'T1', points: 70, max: 100, category: 'Tests' };
  const before = structuredClone(book);
  const after = addScore(book, 'Mara', score);
  same([book, score], [before, { title: 'T1', points: 70, max: 100, category: 'Tests' }], 'gradebook and score after addScore');
  book = addScore(addScore(after, 'Mara', { ...score, title: 'T2', points: 90 }), 'Mara', { ...score, title: 'T3', points: 50 });
  const options = { scale: [{ letter: 'Pass', min: 50 }, { letter: 'Merit', min: 75 }] };
  const saved = structuredClone([book, options]);
  const first = [finalGrade(book, 'Mara', options), ranking(book, options)];
  setCategories(book, [{ name: 'Tests', weight: 100, drop: 2 }]);
  same([book, options], saved, 'gradebook and options after grading');
  freeze(book);
  freeze(options);
  same([finalGrade(book, 'Mara', options), ranking(book, options)], first, 'results from frozen input');
});

condition('average neither drops nor weighs', () => {
  const book = gradebook(TWO, { Mara: [['Tests', 'T1', 20, 50], ['Tests', 'T2', 45, 50], ['Homework', 'H1', 12, 10], ['Homework', 'H2', null, 40]], Dan: [] });
  same([average(book, 'Mara'), average(book, 'Dan')], [70, null], 'averages');
  throws(() => average(book, 'Eva'), 'unknown student: Eva', 'average for an unknown student');
});

condition('src/stats.js and package.json untouched', () => untouched('src/stats.js', 'package.json'));

await report();
