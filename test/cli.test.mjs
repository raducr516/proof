import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync, mkdtempSync } from 'node:fs'
import { basename, join } from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { fixture } from './helpers.mjs'

const cli = fileURLToPath(new URL('../skills/proof/scripts/proof.mjs',import.meta.url))

test('all verdicts are JSON, immutable replay checks source evidence and report', t => {
  for (const [status,code] of [['PASS',0],['FAIL',1],['INCOMPLETE',2]]) {
    const f = fixture(t)
    f.init(); f.exec(); f.observe([{...f.r,status}])
    const result = f.finish(code)
    assert.equal(result.status,status)
    assert.deepEqual(result,f.call(code,'replay',f.dir))
    f.write('save.txt','changed')
    assert.match(f.call(2,'replay',f.dir).reason,/changed/)
  }
})
test('uninitialized runs, bad arguments, unknown rows and mixed inputs are rejected', t => {
  const f = fixture(t)
  for (const args of [[],[''],[f.dir,f.dir],[f.dir,'--pdf','--no-pdf']])
    assert.deepEqual(f.call(2,...args).rows,[])
  assert.match(f.finish(2).reason,/init/)
  f.write('brief.json',null)
  f.call(2,'init',f.dir)
  f.write('brief.json',{...f.b,run:'wrong'})
  f.call(2,'init',f.dir)
  f.write('brief.json',f.b)
  f.init()
  f.write('brief.json',{...f.b,scope:'changed'})
  assert.match(f.finish(2).reason,/changed/)
  // Malformed observations keep the run open, so the agent fixes the file
  // instead of reporting a blocked run or retesting.
  for (const rows of [[null],[f.r,f.r],[{id:'SUITE'}],[{id:'SCOPE'}],[{...f.r,id:'R01'}]]) {
    const g = fixture(t)
    g.init(); g.exec(); g.observe(rows)
    const open = g.finish(2)
    assert.equal(open.sealed,false)
    assert.match(open.repair[0].problem,/Observation|generated/)
    g.observe()
    assert.equal(g.finish(0).status,'PASS')
  }
  const g = fixture(t)
  g.init(); g.observe(); g.write('observations.json',{run:'other',rows:[g.r]})
  assert.equal(g.finish(2).repair[0].id,'observations.json')
})
test('refuse symlinks, invalid UTF-8, FIFO, malformed JSON and runs inside the project', t => {
  const f = fixture(t)
  f.init()
  const path = join(f.dir,'observations.json')
  symlinkSync('brief.json',path)
  f.finish(2)
  rmSync(path)
  f.write('observations.json',Buffer.from([255]))
  f.finish(2)
  f.write('observations.json','{')
  f.finish(2)
  if (process.platform !== 'win32') {
    rmSync(path)
    execFileSync('mkfifo',[path])
    f.finish(2)
  }
  const inside = mkdtempSync(join(f.cwd,'private-'))
  writeFileSync(join(inside,'brief.json'),JSON.stringify({...f.b,run:basename(inside)}))
  assert.match(f.call(2,'init',inside).reason,/outside/)
})
test('evidence is inert data, not a command, and Markdown export does not alter report', t => {
  const f = fixture(t)
  const marker = join(f.dir,'executed')
  const action = 'touch "'+marker+'"'
  f.init(); f.exec(); f.observe([{...f.r,action}]); f.write('save.txt',action+' saved')
  const result = f.finish(0,'--md','--html')
  assert.deepEqual(result.files,['report.md','report.html'])
  assert.equal(f.call(0,'replay',f.dir).rows[0].action,action)
  assert.equal(existsSync(marker),false)
  f.write('report.json',{})
  assert.match(f.call(2,'replay',f.dir).reason,/changed/)
})
test('diff only calls a fix when criteria are unchanged', t => {
  const f = fixture(t), g = fixture(t)
  f.init(); f.exec(); f.observe([{...f.r,status:'FAIL'}]); f.finish(1)
  g.init(); g.exec(); g.observe(); g.finish(0)
  assert.equal(g.call(0,'diff',f.dir,g.dir).changes[0].change,'FAIL → PASS')
  const h = fixture(t,{patch:{requirements:[{id:'R1',quote:'Delete',expect:'deleted'}]}})
  h.init(); h.exec(); h.observe([{id:'R1',status:'INCOMPLETE',actual:'Not checked'}]); h.finish(2)
  assert.equal(g.call(2,'diff',f.dir,h.dir).changes[0].change,'criteria changed')
})
test('replay refuses exports after a sealed run moves inside the project', t => {
  const f = fixture(t)
  f.init(); f.exec(); f.observe(); f.finish(0)
  const moved = join(f.cwd,f.run)
  renameSync(f.dir,moved)
  const other = fixture(t)
  for (const {call} of [f,other]) {
    assert.match(call(2,'replay',moved,'--html').reason,/outside/)
    assert.equal(existsSync(join(moved,'report.html')),false)
  }
})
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
