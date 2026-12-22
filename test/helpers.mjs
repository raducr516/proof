import { mkdtempSync, writeFileSync, rmSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const cli = fileURLToPath(new URL('../skills/proof/scripts/proof.mjs', import.meta.url))
export function fixture(t, { git = true, patch = {}, suite = '' } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'proof-home-'))
  t.after(() => rmSync(home, { recursive:true, force:true }))
  const cwd = join(home, 'app')
  mkdirSync(cwd)
  const dir = mkdtempSync(join(home, 'run-'))
  const run = basename(dir)
  const write = (name, data) => writeFileSync(join(dir, name),
    typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data))
  const source = (name, data) => writeFileSync(join(cwd, name), data)
  const vcs = (...args) => execFileSync('git', args, {cwd, encoding:'utf8'}).trim()
  source('app.mjs', 'export default true')
  source('test.mjs', suite || "import test from 'node:test'; test('one',()=>{})")
  if (git) {
    vcs('init','-q')
    vcs('add','-f','.')
    vcs('-c','user.name=Proof','-c','user.email=test@example.invalid','commit','-qm','base')
  }
  const b = { run, ui:false, base:git ? 'HEAD' : null, scope:'Only app.mjs',
    allowedPaths:['app.mjs'], requirements:[{ id:'R1', quote:'Save', expect:'saved' }], ...patch }
  const r = { id:'R1', status:'PASS', action:'click Save', actual:'saved', file:'save.txt' }
  write('brief.json',b)
  const observe = (rows = [r], extra = {}) => {
    write('observations.json',{run, rows, ...extra})
    write('save.txt','click Save\nsaved')
  }
  // Variables a test sets for the Proof process and the suites it runs.
  const extra = {}
  function call(code, ...args) {
    const env = {...process.env, HOME:home, PROOF_CHROME:'/missing-chrome'}
    delete env.NODE_TEST_CONTEXT
    delete env.NODE_OPTIONS
    Object.assign(env,extra)
    const p = spawnSync(process.execPath, [f.cli,...args], {cwd, env, encoding:'utf8',timeout:15000})
    assert.ifError(p.error)
    assert.equal(p.status,code,p.stdout+p.stderr)
    return JSON.parse(p.stdout)
  }
  const init = (...args) => call(0,'init',dir,...args)
  const exec = (code = 0) => call(code,'exec',dir,'--',process.execPath,'--test','test.mjs')
  const finish = (code, ...args) => call(code,dir,'--no-pdf',...args)
  const read = name => readFileSync(join(dir,name),'utf8')
  // cli can be replaced by an installed copy.
  const f = {cwd,home,dir,run,write,source,vcs,b,r,observe,call,init,exec,finish,read,env:extra,cli}
  return f
}

const fail = "import test from 'node:test'; test('bad',()=>{throw Error('broken')})"

// A committed project with these package scripts and extra files.
export function project(t, scripts, files = {}) {
  const f = fixture(t)
  for (const [name,text] of Object.entries({'package.json':JSON.stringify({name:'app',version:'1.0.0',scripts}),
    'fail.mjs':fail,...files})) f.source(name,text)
  f.vcs('add','.')
  f.vcs('-c','user.name=Proof','-c','user.email=test@example.invalid','commit','-qm','scripts')
  f.init()
  return f
}
export const npm = (f, code, ...args) => f.call(code,'exec',f.dir,'--','npm',...args)
