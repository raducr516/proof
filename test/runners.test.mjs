import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { summary } from '../skills/proof/scripts/runners.mjs'
import { fixture, npm, project } from './helpers.mjs'

// Summaries copied from real runs of pytest 9.0, unittest on Python 3.11 and
// 3.14, Jest 30.5, Vitest 5.1, Mocha, Go 1.27 and Cargo 1.100.
const vitest = (files,tests,more = '') => ` Test Files  ${files}\n      Tests  ${tests}\n${more}   Start at  02:24:49\n   Duration  1.58s\n`
const jest = (suites,tests) => `Test Suites: ${suites}\nTests:       ${tests}\nSnapshots:   0 total\nTime:        0.774 s\n`
const cargo = counts => `running 1 test\n\ntest result: ${counts}; 0 measured; 0 filtered out; finished in 0.00s\n\n`
const go = result => `=== RUN   TestAdd\n=== RUN   TestAdd/inner\n--- ${result}: TestAdd (0.00s)\n    --- ${result}: TestAdd/inner (0.00s)\nPASS\nok  \tex\t0.132s\n`
const cases = [
  ['pytest','============================== 2 passed in 0.01s ===============================\n','',2,0,{}],
  ['pytest','2 passed in 0.01s\n','',2,0,{}],
  ['pytest','=================== 1 failed, 1 passed in 0.05s ====================\n','',1,1,{}],
  ['pytest','============ 1 passed, 1 skipped, 1 xfailed in 0.05s =============\n','',1,0,{skipped:1,xfailed:1}],
  ['pytest','================== 1 passed, 1 deselected in 0.00s ===================\n','',1,0,{deselected:1}],
  ['pytest','=============== 1 passed, 1 warning in 62.10s (0:01:02) ================\n','',1,0,{}],
  ['pytest','=============================== 1 error in 0.10s ===============================\n','',0,1,{}],
  ['pytest','============================ no tests ran in 0.00s =============================\n','',0,0,{}],
  ['unittest','','Ran 2 tests in 0.000s\n\nOK\n',2,0,{}],
  ['unittest','','Ran 3 tests in 0.000s\n\nFAILED (failures=1, errors=1)\n',1,2,{}],
  ['unittest','','Ran 2 tests in 0.000s\n\nOK (skipped=1)\n',1,0,{skipped:1}],
  ['unittest','','Ran 2 tests in 0.000s\n\nOK (expected failures=1)\n',1,0,{'expected failures':1}],
  ['unittest','','Ran 0 tests in 0.000s\n\nNO TESTS RAN\n',0,0,{}],
  ['Jest','',jest('1 passed, 1 total','2 passed, 2 total'),2,0,{}],
  ['Jest','',jest('1 failed, 1 passed, 2 total','1 failed, 3 passed, 4 total'),3,1,{}],
  ['Jest','',jest('1 passed, 1 total','1 skipped, 1 todo, 1 passed, 3 total'),1,0,{skipped:1,todo:1}],
  // The file could not load, so no test failed.
  ['Jest','',jest('1 failed, 1 total','0 total'),0,1,{}],
  ['Vitest',vitest('1 passed (1)','2 passed (2)'),'',2,0,{}],
  ['Vitest',vitest('1 failed (1)','1 failed | 1 passed (2)'),'',1,1,{}],
  ['Vitest',vitest('1 passed (1)','1 passed | 1 skipped | 1 todo (3)'),'',1,0,{skipped:1,todo:1}],
  ['Vitest',vitest('1 failed (1)','no tests'),'',0,1,{}],
  ['Vitest',vitest('1 passed (1)','2 passed (2)','     Errors  1 error\n'),'',2,1,{}],
  ['Mocha','\n  x\n    ✔ a\n    ✔ b\n\n\n  2 passing (2ms)\n\n','',2,0,{}],
  ['Mocha','  x\n    1) b\n    - c\n\n\n  1 passing (6ms)\n  2 pending\n  1 failing\n\n  1) x\n','',1,1,{pending:2}],
  ['Mocha','\n\n  0 passing (1ms)\n\n','',0,0,{}],
  ['Cargo',cargo('ok. 1 passed; 0 failed; 0 ignored')+cargo('ok. 0 passed; 0 failed; 0 ignored'),'',1,0,{}],
  ['Cargo',cargo('FAILED. 1 passed; 1 failed; 1 ignored'),'error: test failed, to rerun pass `--lib`\n',1,1,{ignored:1}],
  ['Cargo','','error: could not compile `rs` (lib test) due to 1 previous error\n',0,0,{'compile error':1}],
  ['Go',go('PASS')+'?   \tex/none\t[no test files]\n','',1,0,{}],
  ['Go',go('PASS')+'=== RUN   TestY\n    s_test.go:3: bad\n--- FAIL: TestY (0.00s)\n--- SKIP: TestS (0.00s)\nFAIL\nFAIL\tex/sub\t0.236s\nFAIL\n','',1,1,{skipped:1}],
  ['Go',go('PASS')+'FAIL\tex/sub [build failed]\nFAIL\n','',1,1,{}],
  ['Go','FAIL\tex/sub [setup failed]\nFAIL\n','',0,0,{'package not set up':1}],
  ['Go','testing: warning: no tests to run\nPASS\nok  \tex\t0.195s [no tests to run]\n','',0,0,{}],
  ['Go','ok  \tex\t0.245s\n','',0,0,{'package without -v':1}],
  ['Go',go('PASS').replace('0.132s','(cached)'),'',1,0,{'cached package':1}]
]
test('real summaries of other runners are counted', () => {
  for (const [runner,stdout,stderr,passed,failed,rest] of cases)
    assert.deepEqual(summary(stdout,stderr),{runners:[runner],passed,failed,rest},stdout+stderr)
  for (const near of ['Tests: 1 passed\n','2 passing (3ms)\n','  2 passing\n','--- PASS: TestX (0.00s)\n','all 2 passed in the end\n','Ran all test suites.\n','OK\n'])
    assert.equal(summary(near,near),undefined,near)
  assert.equal(summary(cases[0][1]+cases[2][1],'').failed,1)
})

// A command that prints this output and exits with this code.
function prints(f, stdout, stderr, code, name = 'fake-runner') {
  const path = join(f.home,name)
  writeFileSync(path,`#!${process.execPath}
process.stdout.write(${JSON.stringify(stdout)}); process.stderr.write(${JSON.stringify(stderr)})
process.exitCode = ${code}\n`)
  chmodSync(path,0o755)
  return path
}
const good = '2 passed in 0.01s\n'
test('another runner passes only with exit 0, no gap in the counts and no failure sign', t => {
  for (const [stdout,stderr,exit,status] of [
    [good,'',0,'PASS'],
    ['\u001b[32m'+good.trim()+'\u001b[0m\n','',0,'PASS'],
    ['✓ fits 1440 × 900 and returns FAIL\n'+good,'',0,'PASS'],
    ['  ✕ adds\n'+good,'',0,'INCOMPLETE'],
    [good,'',1,'INCOMPLETE'],
    ['1 failed, 1 passed in 0.01s\n','',0,'FAIL'],
    ['1 passed, 1 skipped in 0.01s\n','',0,'INCOMPLETE'],
    ['no tests ran in 0.01s\n','',5,'INCOMPLETE'],
    ['FAILED other.py::test_b\n'+good,'',0,'INCOMPLETE'],
    ['TAP version 13\nnot ok 1 - hidden\n'+good,'',0,'INCOMPLETE']
  ]) {
    const f = fixture(t)
    f.init()
    const suite = f.call({PASS:0,FAIL:1,INCOMPLETE:2}[status],'exec',f.dir,'--',prints(f,stdout,stderr,exit))
    assert.equal(suite.status,status,stdout)
  }
})
test('a package script may use another runner, and Python writes no bytecode', t => {
  const f = project(t,{test:'node print.mjs'},{'print.mjs':`console.log(${JSON.stringify(cases[17][1])})`})
  const suite = npm(f,0,'test')
  assert.equal(suite.status,'PASS')
  assert.match(suite.actual,/2 passed, 0 failed \(Vitest\)/)
  f.observe()
  assert.equal(f.finish(0).status,'PASS')
  const g = fixture(t)
  g.init()
  const path = join(g.home,'pytest')
  writeFileSync(path,'#!/bin/sh\n[ "$PYTHONDONTWRITEBYTECODE" = 1 ] && echo "1 passed in 0.01s"\n')
  chmodSync(path,0o755)
  const python = g.call(0,'exec',g.dir,'--',path)
  assert.match(python.action,/^PYTHONDONTWRITEBYTECODE=1 /)
})
test('go test is asked to name its tests, and a script that hides them may be captured again', t => {
  const f = fixture(t)
  f.init()
  const fake = args => `[ "$*" = "${args}" ] || { echo "wrong: $*"; exit 1; }`
  const path = join(f.home,'go')
  writeFileSync(path,`#!/bin/sh\n${fake('test -v -count=1 ./...')}\nprintf '%b' ${JSON.stringify(go('PASS').replaceAll('\n','\\n').replaceAll('\t','\\t'))}\n`)
  chmodSync(path,0o755)
  assert.equal(f.call(0,'exec',f.dir,'--',path,'test','./...').status,'PASS')
  const g = fixture(t)
  g.init()
  const hidden = g.call(2,'exec',g.dir,'--',prints(g,'ok  \tex\t0.245s\n','',0))
  assert.equal(hidden.retry,true)
  assert.match(hidden.actual,/go test -v -count=1/)
  assert.equal(g.call(0,'exec',g.dir,'--',prints(g,go('PASS'),'',0,'again')).status,'PASS')
})
