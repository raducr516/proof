import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { fixture } from './helpers.mjs'

const pass = "import test from 'node:test'; test('one',()=>{})"
const fail = "import test from 'node:test'; test('bad',()=>{throw Error('broken')})"

// A committed project with these package scripts and extra files.
function project(t, scripts, files = {}) {
  const f = fixture(t)
  for (const [name,text] of Object.entries({'package.json':JSON.stringify({name:'app',version:'1.0.0',scripts}),
    'fail.mjs':fail,...files})) f.source(name,text)
  f.vcs('add','.')
  f.vcs('-c','user.name=Proof','-c','user.email=test@example.invalid','commit','-qm','scripts')
  f.init()
  return f
}
const npm = (f, code, ...args) => f.call(code,'exec',f.dir,'--','npm',...args)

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
