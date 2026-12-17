import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './helpers.mjs'
import { createHash } from 'node:crypto'
import { readdirSync } from 'node:fs'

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
