import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './helpers.mjs'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

test('a skipped suite never passes, even with exit code zero', t => {
  const f = fixture(t,{suite:"import test from 'node:test'; test.skip('one',()=>{})"})
  f.init(); f.exec(2); f.observe()
  const row = f.finish(2).rows.find(r=>r.id==='SUITE')
  assert.equal(row.exitCode,0)
  assert.match(row.actual,/skip/i)
  assert.ok(row.file && row.action && row.durationMs >= 0)
})
test('capture real failure, preserve log and prevent overwriting', t => {
  const f = fixture(t,{suite:"import test from 'node:test'; test('one',()=>{throw Error('wrong')})"})
  f.init(); f.exec(1); f.exec(2)
  assert.equal(f.finish(1).rows.find(r=>r.id==='SUITE').exitCode,1)
  assert.match(f.read('suite.log'),/wrong/)
})
test('no shell evaluation, unrecognized zero, missing command and empty suite are incomplete', t => {
  for (const args of [[process.execPath,'-e','console.log(process.argv[1])','$(touch marker)'],
    ['nonexistent-test-command-123'],[process.execPath,'--test','--test-name-pattern=missing','test.mjs']]) {
    const f = fixture(t)
    f.init(); f.call(2,'exec',f.dir,'--',...args); f.observe()
    assert.equal(f.finish(2).rows.find(r=>r.id==='SUITE').status,'INCOMPLETE')
    assert.equal(existsSync(join(f.cwd,'marker')),false)
  }
})
test('editing captured metadata cannot make a skipped suite pass',t=>{
  const f = fixture(t,{suite:"import test from 'node:test'; test.skip('one',()=>{})"})
  f.init(); f.exec(2); f.observe()
  const capture = JSON.parse(f.read('suite.json'))
  capture.suite.status='PASS'
  f.write('suite.json',capture)
  assert.match(f.finish(2).reason,/changed/)
})
test('suite log changes invalidate a capture, secrets are scrubbed before writing',t=>{
  const f = fixture(t,{suite:"import test from 'node:test'; test('one',()=>console.log('postgres://alice:hunter2@localhost/app'))"})
  f.init(); f.exec(); f.observe()
  assert.doesNotMatch(f.read('suite.log'),/hunter2/)
  f.write('suite.log','ok')
  assert.match(f.finish(2).reason,/changed/)
})
