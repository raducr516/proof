import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './helpers.mjs'
import { existsSync, readFileSync } from 'node:fs'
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
  f.init(); f.exec(1); f.exec(2); f.observe()
  assert.equal(f.finish(1).rows.find(r=>r.id==='SUITE').exitCode,1)
  assert.match(f.read('suite.log'),/wrong/)
})
test('no shell evaluation, unrecognized zero, missing command and empty suite are incomplete', t => {
  for (const args of [[process.execPath,'-e','console.log(process.argv[1])','$(touch marker)'],
    ['nonexistent-test-command-123'],[process.execPath,'--test','--test-name-pattern=missing','test.mjs']]) {
    const f = fixture(t)
    f.init(); f.call(2,'exec',f.dir,'--',...args); f.observe()
    if (args[0].startsWith('nonexistent')) {
      // Nothing was captured, so the run stays open until exec or a blocker.
      assert.deepEqual(f.finish(2).repair.map(r=>r.id),['SUITE'])
      f.observe([f.r],{suiteBlocker:'No test command available'})
    }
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
test('empty Node files are wrappers, even with discovery, directories or absolute paths', t => {
  for (const mode of ['file','discovery','directory','absolute']) {
    const f = fixture(t,{suite:'// no tests'})
    const args = {file:['test.mjs'], discovery:[], directory:['.'], absolute:[join(f.cwd,'test.mjs')]}
    f.init()
    const result = f.call(2,'exec',f.dir,'--',process.execPath,'--test',...args[mode])
    assert.equal(result.status,'INCOMPLETE')
    if (mode==='directory' && result.exitCode===1) {
      // Older Node versions reject "." as a test target before running TAP.
      assert.match(f.read('suite.log'),/Could not find '\.'/)
      assert.match(result.actual,/test target/i)
    } else {
      assert.equal(result.exitCode,0)
      assert.match(result.actual,/empty/i)
    }
  }
})
test('real cases still count when Node also discovers an empty test file', t => {
  const f = fixture(t)
  f.source('empty.test.mjs','')
  f.init()
  assert.equal(f.call(0,'exec',f.dir,'--',process.execPath,'--test').status,'PASS')
})

test('a missing Node test target reports a specific blocker, not a failing assertion',t=>{
  const f = fixture(t)
  f.init()
  const result = f.call(2,'exec',f.dir,'--',process.execPath,'--test','absent.test.mjs')
  assert.equal(result.status,'INCOMPLETE')
  assert.equal(result.exitCode,1)
  assert.match(result.actual,/test target/i)
  assert.match(f.read('suite.log'),/absent.test.mjs/)
})
test('coverage tables after the Node summary are accepted', t => {
  const f = fixture(t)
  f.init()
  assert.equal(f.call(0,'exec',f.dir,'--',process.execPath,'--test','--experimental-test-coverage','test.mjs').status,'PASS')
})
test('a suite over 1 MiB of output is graded and its saved log is shortened', t => {
  const f = fixture(t,{suite:"import test from 'node:test'; test('one',()=>console.log(('x'.repeat(99)+'\\n').repeat(30000)))"})
  f.init(); f.exec(); f.observe()
  assert.match(f.read('suite.log'),/characters omitted/)
  assert.ok(f.read('suite.log').length < 1.5e6)
  assert.equal(f.finish(0).status,'PASS')
})
test('a hanging suite stops at suiteTimeout with everything it started', t => {
  const f = fixture(t,{patch:{suiteTimeout:1}})
  f.write('../hang.mjs',`import {spawn} from 'node:child_process'; import {writeFileSync} from 'node:fs'
const child = spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'})
writeFileSync(${JSON.stringify(join(f.home,'pid'))},String(child.pid)); setInterval(()=>{},1000)`)
  f.init()
  const suite = f.call(2,'exec',f.dir,'--',process.execPath,join(f.home,'hang.mjs'))
  assert.match(suite.actual,/no result after 1 s.*suiteTimeout/)
  const pid = Number(readFileSync(join(f.home,'pid'),'utf8'))
  assert.throws(()=>process.kill(pid,0),{code:'ESRCH'})
  for (const suiteTimeout of [0,1.5,'9',1801]) {
    const g = fixture(t,{patch:{suiteTimeout}})
    assert.match(g.call(2,'init',g.dir).reason,/suiteTimeout/)
  }
})
test('a suite that changes the project is reported at once, with the file', t => {
  const f = fixture(t,{suite:"import test from 'node:test'; import fs from 'node:fs'; test('one',()=>fs.writeFileSync('out.txt','x'))"})
  f.init()
  assert.match(f.exec(2).reason,/test command changed the project.*Changed: out\.txt\./)
})
