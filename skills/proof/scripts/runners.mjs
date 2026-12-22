// Reads the summary lines of pytest, unittest, Jest and Vitest. Several
// summaries, such as two pytest runs in one script, are added up. Whatever is
// neither passed nor failed (skipped, todo, xfailed, deselected) goes to rest,
// which keeps a suite from passing. Warnings are not results.

// Lines that Node, Mocha or these runners start with a failed test. Anchored,
// since a test may be called "fits 1440 × 900" or "returns FAIL".
export const FAILED = /^\s*(?:not ok \d|[✖✕✗×] |FAIL(?:ED|URES?)?\b)/m

const IGNORED = new Set(['warning','warnings','rerun','reruns','subtests passed','total'])

// "1 failed, 2 passed" or "1 failed | 2 passed" as [count, word] pairs.
const items = (list, split) => list.split(split).map(item => /^(\d+) (.+)$/.exec(item.trim())).filter(Boolean)
  .map(([,n,word]) => [Number(n),word])

const PYTEST = /^(?:=+ )?((?:\d+ [a-z ]+)(?:, \d+ [a-z ]+)*|no tests ran) in \d[\d.]*s(?: \([\d:, a-z]+\))?(?: =+)?$/gm
const UNITTEST = /^Ran (\d+) tests? in [\d.]+s\s+^(OK|FAILED|NO TESTS RAN)(?: \(([^)\n]*)\))?\s*$/gm
const JEST = /^Test Suites: +(.*\d+ total)\n^Tests: +(.*\d+ total)$/gm
const VITEST = /^ *Test Files +(.*\(\d+\))\n^ *Tests +(.*\(\d+\)|no tests)$(?:\n^ *(?:Type )?Errors +(\d+) errors?$)?/gm

export function summary(stdout, stderr) {
  const runners = new Set(), rest = {}
  let passed = 0, failed = 0
  const add = (runner, pairs) => {
    runners.add(runner)
    for (const [n,word] of pairs) {
      if (word === 'passed') passed += n
      else if (/^(?:failed|failures?|errors?|unexpected successes)$/.test(word)) failed += n
      else if (n && !IGNORED.has(word)) rest[word] = (rest[word] ?? 0)+n
    }
  }
  for (const [,list] of stdout.matchAll(PYTEST)) add('pytest',items(list,', '))
  for (const [,ran,,list = ''] of stderr.matchAll(UNITTEST)) {
    // "failures=1, skipped=2" counts tests inside Ran, so the rest passed.
    const pairs = list.split(', ').map(x => /^(.+)=(\d+)$/.exec(x)).filter(Boolean).map(([,word,n]) => [Number(n),word])
    add('unittest',[[Math.max(0,pairs.reduce((left,[n]) => left-n,Number(ran))),'passed'],...pairs])
  }
  for (const text of [stdout,stderr]) for (const [,suites,tests] of text.matchAll(JEST)) {
    const cases = items(tests,', ')
    add('Jest',cases)
    // A file that cannot load has no failed test, only a failed suite.
    if (!cases.some(([,word]) => word === 'failed')) add('Jest',items(suites,', ').filter(([,word]) => word === 'failed'))
  }
  for (const [,files,tests,errors] of stdout.matchAll(VITEST)) {
    const cases = items(tests.replace(/ *\(\d+\)$/,''),' | ')
    add('Vitest',cases)
    if (!cases.some(([,word]) => word === 'failed')) add('Vitest',items(files.replace(/ *\(\d+\)$/,''),' | ').filter(([,word]) => word === 'failed'))
    if (errors) add('Vitest',[[Number(errors),'errors']])
  }
  if (runners.size) return {runners:[...runners],passed,failed,rest}
}
