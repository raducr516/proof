import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { npm, project } from './helpers.mjs'

test('one more exec is allowed after an unrecognized zero exit, and both attempts are reported', t => {
  const f = project(t,{test:'node --test --test-reporter=spec test.mjs'})
  npm(f,2,'test')
  const retry = f.call(0,'exec',f.dir,'--',process.execPath,'--test','test.mjs')
  assert.equal(retry.status,'PASS')
  assert.match(f.call(2,'exec',f.dir,'--',process.execPath,'--test','test.mjs').reason,/already captured/)
  f.observe()
  const report = f.finish(0,'--md')
  const suite = report.rows.find(r=>r.id==='SUITE')
  assert.equal(suite.file,'suite-retry.log')
  assert.equal(suite.retry,undefined)
  assert.equal(suite.earlier.file,'suite.log')
  assert.match(suite.earlier.actual,/Unrecognized/)
  assert.match(f.read('report.md'),/Earlier attempt.*npm.*exit 0.*Unrecognized/)
  assert.deepEqual(report.rows,f.call(0,'replay',f.dir).rows)
  f.write('suite.log','changed')
  assert.match(f.call(2,'replay',f.dir).reason,/changed/)
})

test('no second exec after a failure, a nonzero exit or a format that shows failures', t => {
  const cases = [
    [{test:'node --test fail.mjs'},1],
    [{test:'node -e "process.exit(3)"'},2],
    [{test:'node --test --test-reporter=spec fail.mjs || true'},2],
    // Other runners: Jest reports on stderr, Mocha and Vitest on stdout.
    [{test:'echo "Tests: 1 failed, 2 passed, 3 total" >&2'},2],
    [{test:'echo "  2 passing"; echo "  1 failing"'},2],
    [{test:'echo " × adds"'},2],
    [{test:'echo "FAIL src/a.test.js"'},2]
  ]
  for (const [scripts,code] of cases) {
    const f = project(t,scripts)
    assert.equal(npm(f,code,'test').retry,undefined)
    assert.match(f.call(2,'exec',f.dir,'--',process.execPath,'--test','test.mjs').reason,/already captured/)
    f.observe()
    assert.notEqual(f.finish(code).status,'PASS')
  }
})

test('an edited first capture cannot open a retry', t => {
  const f = project(t,{test:'node --test fail.mjs'})
  npm(f,1,'test')
  const record = JSON.parse(f.read('suite.json'))
  record.suite.retry = true
  f.write('suite.json',record)
  assert.match(f.call(2,'exec',f.dir,'--',process.execPath,'--test','test.mjs').reason,/changed/)
  assert.equal(existsSync(join(f.dir,'suite-retry.log')),false)
})

test('a reporter hidden from package.json conflicts visibly and allows one retry', t => {
  const f = project(t,{test:'sh run-tests.sh'},{'run-tests.sh':'node --test --test-reporter=spec test.mjs\n'})
  const suite = npm(f,2,'test')
  assert.match(suite.actual,/Reporter conflict/)
  assert.equal(suite.retry,true)
  assert.equal(f.call(0,'exec',f.dir,'--',process.execPath,'--test','test.mjs').status,'PASS')
})

test('a failing TAP document before a reporter conflict is not a conflict', t => {
  const f = project(t,{test:'sh run-tests.sh'},{'run-tests.sh':'node --test fail.mjs; node --test --test-reporter=spec test.mjs\n'})
  const suite = npm(f,1,'test')
  assert.equal(suite.status,'FAIL')
  assert.equal(suite.retry,undefined)
})
