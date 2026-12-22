import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { summary } from '../skills/proof/scripts/runners.mjs'
import { fixture, npm, project } from './helpers.mjs'

// Summaries copied from real runs of pytest 9.0, unittest on Python 3.11 and
// 3.14, Jest 30.5 and Vitest 5.1.
const vitest = (files,tests,more = '') => ` Test Files  ${files}\n      Tests  ${tests}\n${more}   Start at  02:24:49\n   Duration  1.58s\n`
const jest = (suites,tests) => `Test Suites: ${suites}\nTests:       ${tests}\nSnapshots:   0 total\nTime:        0.774 s\n`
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
  ['Vitest',vitest('1 passed (1)','2 passed (2)','     Errors  1 error\n'),'',2,1,{}]
]
test('real summaries of other runners are counted', () => {
  for (const [runner,stdout,stderr,passed,failed,rest] of cases)
    assert.deepEqual(summary(stdout,stderr),{runners:[runner],passed,failed,rest},stdout+stderr)
  for (const near of ['Tests: 1 passed\n','2 passing (3ms)\n','all 2 passed in the end\n','Ran all test suites.\n','OK\n'])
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
