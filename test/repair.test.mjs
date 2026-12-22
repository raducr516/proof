import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { fixture } from './helpers.mjs'

const cli = fileURLToPath(new URL('../skills/proof/scripts/proof.mjs',import.meta.url))

test('evidence that needs repair keeps the run open instead of forcing a full retest', t => {
  const f = fixture(t)
  f.init(); f.exec(); f.observe()
  f.write('save.txt','saved only')
  const open = f.finish(2)
  assert.equal(open.status,'INCOMPLETE')
  assert.equal(open.sealed,false)
  assert.deepEqual(open.repair.map(r=>r.id),['R1'])
  assert.match(open.repair[0].problem,/save\.txt does not contain the exact action text/)
  assert.ok(!existsSync(join(f.dir,'report.json')) && !existsSync(join(f.dir,'scope.log')))
  f.write('save.txt','click Save\nsaved')
  const sealed = f.finish(0)
  assert.equal(sealed.status,'PASS')
  assert.equal(sealed.repair,undefined)
  assert.ok(sealed.rows.every(r=>r.repair===undefined))
  assert.deepEqual(sealed,f.call(0,'replay',f.dir))
})
test('init can capture the suite in the same call', t => {
  const f = fixture(t)
  const started = f.call(0,'init',f.dir,'--',process.execPath,'--test','test.mjs')
  assert.equal(started.suite.id,'SUITE')
  assert.equal(started.suite.status,'PASS')
  assert.ok(started.controls.includes('SUITE'))
  assert.match(f.call(2,'exec',f.dir,'--',process.execPath,'--test','test.mjs').reason,/already captured/)
  f.observe()
  assert.equal(f.finish(0).rows.find(r=>r.id==='SUITE').status,'PASS')
  const g = fixture(t, {suite:"import test from 'node:test'; test('one',()=>{throw Error('x')})"})
  assert.equal(g.call(1,'init',g.dir,'--',process.execPath,'--test','test.mjs').suite.status,'FAIL')
})
test('inline output becomes engine-written evidence and cannot be duplicated', t => {
  const f = fixture(t)
  f.init(); f.exec()
  const row = {id:'R1',status:'PASS',action:'click Save',actual:'saved',output:'clicked\nsaved'}
  f.write('observations.json',{run:f.run,rows:[row]})
  const report = f.finish(0)
  const r1 = report.rows.find(r=>r.id==='R1')
  assert.equal(r1.file,'proof-R1.txt')
  assert.equal(f.read('proof-R1.txt'),'action: click Save\nactual: saved\n\nclicked\nsaved\n')
  assert.deepEqual(report,f.call(0,'replay',f.dir))
  const h = fixture(t,{patch:{requirements:[...f.b.requirements,{id:'R2',quote:'Reload',expect:'saved'}]}})
  h.init(); h.exec()
  h.write('observations.json',{run:h.run,rows:[row,{...row,id:'R2'}]})
  const open = h.finish(2)
  assert.equal(open.sealed,false)
  assert.match(open.repair.map(r=>r.problem).join(' '),/same output/)
  h.write('observations.json',{run:h.run,rows:[row,{...row,id:'R2',output:'reloaded\nsaved'}]})
  assert.equal(h.finish(0).status,'PASS')
  for (const bad of [{output:''},{output:'x',file:'save.txt'},{file:'proof-R1.txt'}]) {
    const k = fixture(t)
    k.init(); k.exec()
    k.write('save.txt','click Save\nsaved')
    k.write('observations.json',{run:k.run,rows:[{...f.r,...bad}]})
    assert.equal(k.finish(2).sealed,false)
  }
})
test('actual must be an excerpt of the raw output, not of the header', t => {
  const f = fixture(t)
  f.init(); f.exec()
  const row = {id:'R1',status:'PASS',action:'click Save',actual:'saved',output:'clicked\nstored'}
  f.write('observations.json',{run:f.run,rows:[row]})
  const open = f.finish(2)
  assert.equal(open.sealed,false)
  assert.deepEqual(open.repair.map(r=>r.id),['R1'])
  assert.match(open.repair[0].problem,/R1.*actual.*verbatim/)
  // A multi-line action cannot smuggle the actual into the header.
  f.write('observations.json',{run:f.run,rows:[{...row,action:'click Save\nsaved'}]})
  assert.equal(f.finish(2).sealed,false)
  f.write('save.txt','action: click Save\nactual: saved\n\nclicked\nstored')
  f.write('observations.json',{run:f.run,rows:[{...f.r,file:'save.txt'}]})
  assert.match(f.finish(2).repair[0].problem,/R1.*save\.txt.*verbatim/)
  f.write('save.txt','actual: saved\naction: click Save')
  assert.equal(f.finish(2).sealed,false)
  f.write('save.txt','action: click Save\nactual: saved\n\nclicked\n  saved\n')
  assert.equal(f.finish(0).status,'PASS')
  const g = fixture(t)
  g.init(); g.exec()
  g.write('observations.json',{run:g.run,rows:[{...row,actual:'Saved:  test@example.invalid',
    output:'click Save\nSaved:\ntest@example.invalid'}]})
  assert.equal(g.finish(0).status,'PASS')
})
test('blocked rows may share one blocker and need no excerpt', t => {
  const f = fixture(t,{patch:{ui:true}})
  f.init(); f.exec()
  const blocked = id => ({id,status:'INCOMPLETE',action:'open the app in a browser',actual:'No browser available',
    output:'Error: browserType.launch: Executable does not exist'})
  f.write('observations.json',{run:f.run,rows:[{...blocked('R1'),actual:'Not tested'},
    blocked('DESKTOP'),blocked('MOBILE'),{...blocked('CONSOLE'),output:''}]})
  const report = f.finish(2)
  assert.notEqual(report.sealed,false)
  assert.deepEqual(report.rows.map(r=>r.status),
    ['INCOMPLETE','PASS','PASS','INCOMPLETE','INCOMPLETE','INCOMPLETE'])
})
test('suite output and another row\'s output cannot satisfy a manual check', t => {
  const f = fixture(t)
  f.init(); f.exec()
  const log = f.read('suite.log')
  const pass = {id:'R1',status:'PASS',action:'node --test',actual:'1 passed'}
  for (const output of [log, log+'\nsaved', log.split('\n').slice(2,9).join('\n')]) {
    f.write('observations.json',{run:f.run,rows:[{...pass,output}]})
    const open = f.finish(2)
    assert.equal(open.sealed,false)
    assert.match(open.repair[0].problem,/R1.*suite/)
  }
  // A short output that happens to occur in the suite log stays allowed.
  const line = log.split('\n').find(l=>l.startsWith('ok 1'))
  f.write('observations.json',{run:f.run,rows:[{...pass,actual:line,output:line}]})
  assert.equal(f.finish(0).status,'PASS')
  const h = fixture(t,{patch:{requirements:[...f.b.requirements,{id:'R2',quote:'Reload',expect:'saved'}]}})
  h.init(); h.exec()
  h.write('save.txt','action: click Save\nactual: saved\n\nclicked\nsaved\n')
  h.write('observations.json',{run:h.run,rows:[{...h.r},
    {id:'R2',status:'PASS',action:'reload',actual:'saved',output:'clicked\n saved'}]})
  const open = h.finish(2)
  assert.deepEqual(open.repair.map(r=>r.id),['R2'])
  assert.match(open.repair[0].problem,/R2.*same output.*R1/)
})
test('init with an empty or unknown test command fails before the run starts', t => {
  const f = fixture(t)
  for (const argv of [[],[''],['nonexistent-test-command-123','--test'],['./missing-runner']]) {
    assert.match(f.call(2,'init',f.dir,'--',...argv).reason,/command/i)
    assert.deepEqual(readdirSync(f.dir),['brief.json'])
  }
  assert.equal(f.call(0,'init',f.dir,'--',process.execPath,'--test','test.mjs').suite.status,'PASS')
})
test('an omitted row keeps the run open until it is added or marked incomplete', t => {
  const b = patch => ({patch:{requirements:[{id:'R1',quote:'Save',expect:'saved'},{id:'R2',quote:'Reload',expect:'kept'}],...patch}})
  const f = fixture(t,b())
  f.init(); f.exec(); f.observe([{...f.r,status:'FAIL'}])
  // Even a real failure does not seal while a check has no row.
  const open = f.finish(2)
  assert.equal(open.sealed,false)
  assert.deepEqual(open.repair.map(r=>r.id),['R2'])
  assert.match(open.repair[0].problem,/R2: no row.*INCOMPLETE/)
  assert.match(open.reason,/INCOMPLETE with the reason/)
  assert.ok(!existsSync(join(f.dir,'report.json')) && !existsSync(join(f.dir,'scope.log')))
  // An explicit blocker always seals, and it never passes.
  f.observe([{...f.r,status:'FAIL'},{id:'R2',status:'INCOMPLETE',actual:'Reload not checked: no browser'}])
  const sealed = f.finish(1)
  assert.equal(sealed.rows.find(r=>r.id==='R2').actual,'Reload not checked: no browser')
  // A blocked row without a reason seals as well, so the run cannot stay open for lack of one.
  const g = fixture(t,b())
  g.init(); g.exec(); g.observe([f.r,{id:'R2',status:'INCOMPLETE'}])
  assert.equal(g.finish(2).rows.find(r=>r.id==='R2').actual,'Missing blocker')
  // Adding the row from captured output can still reach PASS.
  const h = fixture(t,b())
  h.init(); h.exec(); h.observe()
  assert.equal(h.finish(2).sealed,false)
  h.write('reload.txt','reload\nkept')
  h.observe([h.r,{id:'R2',status:'PASS',action:'reload',actual:'kept',file:'reload.txt'}])
  assert.equal(h.finish(0).status,'PASS')
})
test('missing observations or suite keep the run open, an ambiguous omission seals', t => {
  const f = fixture(t,{patch:{ui:true}})
  f.init()
  assert.deepEqual(f.finish(2).repair.map(r=>r.id),['R1','SUITE','DESKTOP','MOBILE','CONSOLE'])
  f.observe([{...f.r,status:'INCOMPLETE',actual:'No browser'},
    ...['DESKTOP','MOBILE','CONSOLE'].map(id=>({id,status:'INCOMPLETE',actual:'No browser'}))])
  assert.match(f.finish(2).repair[0].problem,/exec.*suiteBlocker/)
  f.observe([{...f.r,status:'INCOMPLETE',actual:'No browser'},
    ...['DESKTOP','MOBILE','CONSOLE'].map(id=>({id,status:'INCOMPLETE',actual:'No browser'}))],{suiteBlocker:'No test command'})
  assert.equal(f.finish(2).rows.find(r=>r.id==='SUITE').actual,'No test command')
  const g = fixture(t,{patch:{requirements:[{id:'R1',quote:'Fast',expect:'No threshold given',ambiguous:true}]}})
  g.init(); g.exec(); g.observe([])
  assert.match(g.finish(2).rows[0].actual,/Unresolved criterion/)
})

test('a run started in the project can be finished from another directory', t => {
  const f = fixture(t)
  f.init(); f.exec(); f.observe()
  const env = {...process.env, HOME:f.home, PROOF_CHROME:'/missing-chrome'}
  const p = spawnSync(process.execPath,[cli,f.dir,'--no-pdf'],{cwd:f.dir,env,encoding:'utf8'})
  assert.equal(p.status,0,p.stdout+p.stderr)
  assert.equal(JSON.parse(p.stdout).status,'PASS')
  // The project is still the one checked: a later source change is caught there.
  const g = fixture(t)
  g.init(); g.exec(); g.observe()
  g.source('app.mjs','export default false')
  const q = spawnSync(process.execPath,[cli,g.dir,'--no-pdf'],{cwd:g.dir,env:{...env,HOME:g.home},encoding:'utf8'})
  assert.notEqual(q.status,0)
})
