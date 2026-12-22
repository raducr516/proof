import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { fixture, npm, project } from './helpers.mjs'

test('npm test with node:test is read as TAP, and the action names the variable Proof added', t => {
  const f = project(t,{test:'node --test test.mjs'})
  const suite = npm(f,0,'test')
  assert.equal(suite.status,'PASS')
  assert.equal(suite.action,'NODE_OPTIONS="--test-reporter=tap --require tap.cjs" ["npm","test"]')
  assert.match(f.read('suite.log'),/^> app@1\.0\.0 test$/m)
  f.observe()
  assert.equal(f.finish(0).rows.find(r=>r.id==='SUITE').status,'PASS')
})

test('npm run, two TAP documents and an existing NODE_OPTIONS', t => {
  // The suite itself fails if the options already set were dropped.
  const f = project(t,{check:'node --test test.mjs && node --test test.mjs'},{'test.mjs':
    "import test from 'node:test'; import assert from 'node:assert';"+
    "test('kept',()=>assert.match(process.env.NODE_OPTIONS,/--max-old-space-size=300/))"})
  f.env.NODE_OPTIONS = '--max-old-space-size=300'
  const suite = npm(f,0,'run','check')
  assert.equal(suite.status,'PASS')
  assert.match(suite.actual,/2 passed.*in 2 TAP documents/)
  assert.equal(suite.action,'NODE_OPTIONS="--max-old-space-size=300 --test-reporter=tap --require tap.cjs" ["npm","run","check"]')
})

test('a failure in any TAP document fails, even when the script exits 0', t => {
  for (const script of ['node --test fail.mjs; node --test test.mjs','node --test test.mjs && node --test fail.mjs']) {
    const f = project(t,{test:script})
    const suite = npm(f,1,'test')
    assert.equal(suite.status,'FAIL')
    assert.match(suite.actual,/1 passed, 1 failed/)
  }
})

test('scripts that are not node:test or print more than TAP stay incomplete', t => {
  for (const script of ['node -e "console.log(\'Tests: 1 passed\')"','node --test test.mjs && node -e "console.log(\'done\')"',
    'node --test --test-reporter=spec test.mjs']) {
    const f = project(t,{test:script})
    const suite = npm(f,2,'test')
    assert.equal(suite.status,'INCOMPLETE')
    assert.match(suite.actual,/Unrecognized/)
    assert.equal(suite.retry,true)
  }
})

test('a script with its own reporter is left alone and may print TAP itself', t => {
  const f = project(t,{test:'node --test --test-reporter=tap test.mjs'})
  const suite = npm(f,0,'test')
  assert.equal(suite.status,'PASS')
  assert.equal(suite.action,'["npm","test"]')
})

test('classic Yarn lines around TAP are allowed for a script runner only', t => {
  const f = project(t,{test:'node --test test.mjs'})
  const bin = join(f.home,'bin')
  mkdirSync(bin)
  const fake = join(bin,'yarn')
  writeFileSync(fake,`#!${process.execPath}
const {spawnSync} = require('node:child_process')
console.log('yarn run v1.22.22\\n$ node --test test.mjs')
const p = spawnSync(${JSON.stringify(process.execPath)},['--test','test.mjs'],{stdio:'inherit'})
console.log('Done in 0.31s.')
process.exit(p.status)
`)
  chmodSync(fake,0o755)
  f.env.PATH = bin+delimiter+process.env.PATH
  const suite = f.call(0,'exec',f.dir,'--','yarn','test')
  assert.equal(suite.status,'PASS')
  assert.match(suite.action,/^NODE_OPTIONS=/)
  // The same lines around a direct command are not accepted.
  const g = fixture(t)
  g.init()
  const direct = g.call(2,'exec',g.dir,'--',process.execPath,'-e',
    "console.log('> x'); require('node:child_process').spawnSync(process.execPath,['--test','--test-reporter=tap','test.mjs'],{stdio:'inherit'})")
  assert.match(direct.actual,/Unrecognized/)
})

test('tests that start their own node --test do not inherit the reporter', t => {
  for (const own of ['','--max-old-space-size=300']) {
    const f = project(t,{test:'node --test nested.mjs'},{'nested.mjs':`
import test from 'node:test'; import assert from 'node:assert'; import {spawnSync} from 'node:child_process'
test('nested',()=>{
  assert.equal(process.env.NODE_OPTIONS ?? '',${JSON.stringify(own)})
  assert.equal(process.env.PROOF_NODE_OPTIONS,undefined)
  const {NODE_TEST_CONTEXT,...env} = process.env
  assert.equal(spawnSync(process.execPath,['--test','--test-reporter=tap','test.mjs'],{env}).status,0)
})`})
    if (own) f.env.NODE_OPTIONS = own
    assert.equal(npm(f,0,'test').status,'PASS')
  }
})

test('a reporter in an unrelated script does not stop Proof from adding its own', t => {
  const spec = 'node --test --test-reporter=spec test.mjs'
  const f = project(t,{test:'node --test test.mjs','check:spec':spec})
  assert.match(npm(f,0,'test').action,/^NODE_OPTIONS=/)
  const g = project(t,{test:'npm run unit',unit:spec})
  assert.equal(npm(g,2,'test').action,'["npm","test"]')
})
