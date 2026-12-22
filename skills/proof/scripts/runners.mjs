// Reads the summaries of pytest, unittest, Jest, Vitest, Mocha, Go and Cargo. Several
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

const MOCHA = /^ {2}(\d+) passing \([\d.]+(?:ms|s|m|h|d)\)$(?:\n^ {2}(\d+) pending$)?(?:\n^ {2}(\d+) failing$)?/gm
const CARGO = /^test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out(?:; finished in [\d.]+s)?$/gm

// Go prints no totals, only a line per test with -v and one per package.
// Subtests are indented and belong to their test. A package that ran without
// -v hides its skipped tests, and a cached one did not run now.
function go(stdout) {
  const pairs = []
  let tests = [], packages = 0, ran = false
  for (const line of stdout.split('\n')) {
    const test = /^--- (PASS|FAIL|SKIP): /.exec(line)?.[1]
    if (test) tests.push([1,{PASS:'passed',FAIL:'failed',SKIP:'skipped'}[test]])
    else if (line.startsWith('=== RUN ')) ran = true
    const [,result,note] = /^(ok|FAIL) *\t\S+(?: *\t| )(\d[\d.]*s|\(cached\)|\[(?:build|setup) failed\])/.exec(line) ?? []
    if (!result) continue
    packages++
    pairs.push(...tests)
    if (result === 'FAIL' && !tests.some(([,word]) => word === 'failed')) pairs.push([1,note === '[setup failed]' ? 'package not set up' : 'failed'])
    if (result === 'ok' && note === '(cached)') pairs.push([1,'cached package'])
    if (result === 'ok' && !ran && !line.endsWith('[no tests to run]')) pairs.push([1,'package without -v'])
    tests = []; ran = false
  }
  if (packages) return pairs
}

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
  for (const [,passed,pending = 0,failing = 0] of stdout.matchAll(MOCHA))
    add('Mocha',[[Number(passed),'passed'],[Number(pending),'pending'],[Number(failing),'failed']])
  for (const [,...counts] of stdout.matchAll(CARGO))
    add('Cargo',counts.map((n,i) => [Number(n),['passed','failed','ignored','measured','filtered out'][i]]))
  // The cause can be the code or a missing linker, so it is not a failed test.
  if (/^error: could not compile `/m.test(stderr)) add('Cargo',[[1,'compile error']])
  const packages = go(stdout)
  if (packages) add('Go',packages)
  if (runners.size) return {runners:[...runners],passed,failed,rest}
}
