import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './helpers.mjs'
import { createHash } from 'node:crypto'
import { readdirSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const installer = fileURLToPath(new URL('../install.mjs',import.meta.url))

test('existing untracked notes can only be excluded with a matching prior digest', t => {
  const hash = createHash('sha256').update('mine').digest('hex')
  for (const [notes,code] of [['mine',0],['changed',1]]) {
    const f = fixture(t,{patch:{preexisting:{'notes.txt':hash}}})
    f.source('notes.txt',notes)
    f.init(); f.exec(); f.observe()
    const scope = f.finish(code).rows.find(r=>r.id==='SCOPE')
    assert.match(scope.actual,/notes.txt/)
  }
})
test('untracked, staged, deleted, moved and committed out-of-scope paths fail', t => {
  for (const change of ['new','stage','delete','rename','commit']) {
    const f = fixture(t)
    f.b.base = f.vcs('rev-parse','HEAD')
    f.write('brief.json',f.b)
    if (change==='delete') f.vcs('rm','test.mjs')
    else if (change==='rename') f.vcs('mv','test.mjs','app2.mjs')
    else {
      f.source('other name.txt','unexpected')
      if (change!=='new') f.vcs('add','.')
      if (change==='commit') f.vcs('-c','user.name=Test','-c','user.email=test@example.invalid','commit','-qm','test')
    }
    f.init(); f.observe([f.r],{suiteBlocker:'Not run in this test'})
    assert.equal(f.finish(1).rows.find(r=>r.id==='SCOPE').status,'FAIL')
  }
})
test('unknown or unresolvable baseline prevents PASS', t => {
  for (const base of [null,'unknown','a'.repeat(40)]) {
    const f = fixture(t,{patch:{base}})
    f.init(); f.exec(); f.observe()
    assert.equal(f.finish(2).rows.find(r=>r.id==='SCOPE').status,'INCOMPLETE')
  }
})
test('changed tracked or untracked content invalidates even a failing run', t => {
  for (const file of ['app.mjs','new.txt']) {
    const f = fixture(t)
    f.source(file,'before'); f.init(); f.source(file,'after'); f.observe()
    assert.match(f.finish(2).reason,/changed/i)
  }
})
test('no Git is explicit and cannot certify historic path claims', t => {
  const f = fixture(t,{git:false,patch:{scope:'Stability only',stabilityOnly:true,allowedPaths:undefined}})
  f.call(2,'init',f.dir)
  f.init('--no-git'); f.exec(); f.observe()
  assert.match(f.finish(0).rows.find(r=>r.id==='SCOPE').actual,/stability/i)
  const g = fixture(t,{git:false})
  g.init('--no-git'); g.exec(); g.observe(); g.finish(2)
})
test('forbidden paths override directory grants without prefix ambiguity',t=>{
  for (const [file,code] of [['app.mjs',1],['app.mjs-copy',0]]) {
    const f = fixture(t,{patch:{allowedPaths:undefined,forbiddenPaths:['app.mjs']}})
    f.source(file,'change'); f.init(); f.exec(); f.observe()
    f.finish(code)
  }
})
test('init refuses a brief without path limits or with mixed path claims', t => {
  const f = fixture(t,{patch:{allowedPaths:undefined}})
  assert.match(f.call(2,'init',f.dir).reason,/Path limits missing.*noPathLimits/)
  for (const patch of [{noPathLimits:true,allowedPaths:['app.mjs']},{noPathLimits:true,allowedPaths:undefined,forbiddenPaths:['x']},
    {noPathLimits:'yes',allowedPaths:undefined}]) {
    f.write('brief.json',{...f.b,...patch})
    assert.match(f.call(2,'init',f.dir).reason,/noPathLimits/)
  }
  assert.deepEqual(readdirSync(f.dir),['brief.json'])
})
test('a task without path limits passes scope only with an attributable baseline', t => {
  const f = fixture(t,{patch:{allowedPaths:undefined,noPathLimits:true}})
  f.source('extra.txt','new'); f.source('app.mjs','export default false')
  f.init(); f.exec(); f.observe()
  const scope = f.finish(0).rows.find(r=>r.id==='SCOPE')
  assert.match(scope.actual,/^The task states no path limits\. Base [a-f0-9]{40}; changes \["app.mjs","extra.txt"\]/)
  // Unknown or unresolvable baselines and no-Git mode stay incomplete.
  for (const base of [null,'unknown','a'.repeat(40)]) {
    const g = fixture(t,{patch:{allowedPaths:undefined,noPathLimits:true,base}})
    g.source('extra.txt','new'); g.init(); g.exec(); g.observe()
    assert.equal(g.finish(2).rows.find(r=>r.id==='SCOPE').status,'INCOMPLETE')
  }
  const h = fixture(t,{git:false,patch:{allowedPaths:undefined,noPathLimits:true}})
  h.init('--no-git'); h.exec(); h.observe()
  assert.match(h.finish(2).rows.find(r=>r.id==='SCOPE').actual,/No Git history/)
})
test('an edit hidden by assume-unchanged or skip-worktree cannot pass scope', t => {
  for (const flag of ['--assume-unchanged','--skip-worktree']) {
    const f = fixture(t)
    f.vcs('update-index',flag,'test.mjs')
    f.source('test.mjs',"import test from 'node:test'; test('weaker',()=>{})")
    f.init(); f.exec(); f.observe()
    assert.match(f.finish(2).rows.find(r=>r.id==='SCOPE').actual,/hidden from Git.*test\.mjs/)
    // The flag alone, an allowed file, or a sparse checkout is not a problem.
    const g = fixture(t)
    g.vcs('update-index',flag,'test.mjs','app.mjs')
    g.source('app.mjs','export default 2')
    g.init(); g.exec(); g.observe(); g.finish(0)
  }
  const h = fixture(t,{patch:{suiteTimeout:60}})
  h.vcs('update-index','--skip-worktree','test.mjs')
  rmSync(join(h.cwd,'test.mjs'))
  h.init(); h.observe([h.r],{suiteBlocker:'Not checked out'})
  assert.equal(h.finish(2).rows.find(r=>r.id==='SCOPE').status,'PASS')
})
test('the running Proof copy may be untracked in the project, other files beside it may not', t => {
  for (const extra of [false,true]) {
    const f = fixture(t)
    const skill = execFileSync(process.execPath,[installer,'claude',f.cwd],{encoding:'utf8'}).trim()
    if (extra) writeFileSync(join(skill,'notes.txt'),'x')
    f.cli = join(skill,'scripts/proof.mjs')
    f.init(); f.exec(); f.observe()
    const scope = f.finish(extra ? 1 : 0).rows.find(r=>r.id==='SCOPE')
    assert.match(scope.actual,/untracked files of the installed Proof skill left out/)
    assert.equal(scope.actual.includes('notes.txt'),extra)
  }
})
test('a nested worktree is one entry whose content must stay the same', t => {
  const start = () => {
    const f = fixture(t,{patch:{allowedPaths:['app.mjs','.claude']}})
    f.vcs('worktree','add','-q','.claude/worktrees/x','-b','x')
    f.init(); f.exec(); f.observe()
    return f
  }
  start().finish(0)
  const f = start()
  f.source('.claude/worktrees/x/app.mjs','changed')
  assert.match(f.finish(2).reason,/Changed: \.claude\/worktrees\/x\//)
})
