import test from 'node:test'
import assert from 'node:assert/strict'
import { linkSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture } from './helpers.mjs'

// A line may prove one requirement and a built-in input check at once, a
// shell probe may save its output as logFile, and passing rows on labelled
// lines may be listed in pass. Every repair problem comes back in one round.
const two = {requirements:[{id:'R1',quote:'Save',expect:'saved'},{id:'R2',quote:'Bad JSON',expect:'400'}]}
const api = {profile:'api',options:[],...two}
function setup(t, patch = api) {
  const f = fixture(t,{patch})
  f.init(); f.exec()
  f.obs = extra => f.write('observations.json',{run:f.run,rows:[],...extra})
  return f
}
const row = (id, status = 'PASS', extra) => ({id,status,action:'node probe.mjs',...extra})
const problems = open => Object.fromEntries(open.repair.map(r=>[r.id,r.problem]))

test('one line labelled with a requirement and HTTP proves both, and only when it says so', t => {
  const f = setup(t)
  const log = 'R1 POST {"title":"a"} -> 201\nR2, HTTP: PATCH invalid JSON -> socket closed; server exited code=1'
  f.obs({log,rows:[row('R1'),row('R2','FAIL'),row('HTTP','FAIL')]})
  const report = f.finish(1)
  const get = id => report.rows.find(r=>r.id===id)
  assert.deepEqual([get('R2').actual,get('R2').lines],['PATCH invalid JSON -> socket closed; server exited code=1',[2,2]])
  assert.deepEqual([get('HTTP').actual,get('HTTP').lines,get('HTTP').status],[get('R2').actual,[2,2],'FAIL'])
  assert.deepEqual(report,f.call(1,'replay',f.dir))
  // An undeclared shared line is still refused, and the message names the fix.
  const g = setup(t)
  g.obs({log:'R1 201\nR2 PATCH invalid JSON -> socket closed',rows:[row('R1'),row('R2','FAIL'),
    row('HTTP','FAIL',{actual:'PATCH invalid JSON -> socket closed'})]})
  assert.match(problems(g.finish(2)).HTTP,/only in lines labelled for other checks/)
  g.obs({log:'R1 201\nR2 PATCH invalid JSON -> socket closed\nHTTP see R2',rows:[row('R1'),row('R2','FAIL'),
    row('HTTP','FAIL',{actual:'PATCH invalid JSON -> socket closed'})]})
  assert.match(problems(g.finish(2)).HTTP,/actual does not occur in its line/)
  // One observation cannot pass one check and fail the other.
  g.obs({log:'R1 201\nR2, HTTP: 400 then GET 200',rows:[row('R1'),row('R2'),row('HTTP','FAIL')]})
  assert.match(problems(g.finish(2)).HTTP,/shares its line with R2 but claims FAIL against PASS/)
})

test('two requirements, a viewport pair, CONSOLE, or an unknown ID never share a line', t => {
  const ui = {ui:true,profile:'web',...two}
  const f = setup(t,ui)
  const rest = 'MOBILE 390: ok\nCONSOLE []\n'
  const all = ['R1','R2','DESKTOP','MOBILE','CONSOLE'].map(id=>row(id))
  f.obs({log:'R1, R2: saved and 400\nDESKTOP 1440: ok\n'+rest,rows:all})
  let p = problems(f.finish(2))
  assert.match(p.R1,/more than one requirement/)
  assert.match(p.R2,/more than one requirement/)
  f.obs({log:'R1 saved\nR2 400\nDESKTOP, MOBILE: ok\nCONSOLE []',rows:all})
  p = problems(f.finish(2))
  assert.match(p.DESKTOP,/DESKTOP, MOBILE, which needs its own line/)
  assert.match(p.MOBILE,/needs its own line/)
  f.obs({log:'R1, CONSOLE: saved, no errors\nR2 400\nDESKTOP 1440: ok\n'+rest,rows:all})
  p = problems(f.finish(2))
  assert.match(p.R1,/shares CONSOLE, which needs its own line/)
  // "Consolidated" is not about the console.
  const k = setup(t,{...ui,requirements:[{id:'R1',quote:'Show a consolidated report',expect:'one report'},two.requirements[1]]})
  k.obs({log:'R1, CONSOLE: one report, no errors\nR2 400\nDESKTOP 1440: ok\n'+rest,rows:all})
  assert.match(problems(k.finish(2)).R1,/shares CONSOLE, which needs its own line/)
  // A requirement about the console is the same observation as CONSOLE.
  const g = setup(t,{...ui,requirements:[two.requirements[0],{id:'R2',quote:'No errors in the browser console',expect:'[]'}]})
  const same = line => g.obs({log:`R1 saved\n${line}\nDESKTOP 1440: ok\nMOBILE 390: ok`,rows:all})
  same('R2, CONSOLE, MOBILE: []')
  assert.match(problems(g.finish(2)).R2,/shares MOBILE, which needs its own line/)
  same('R2, CONSOLE desktop, mobile: []')
  assert.equal(g.finish(0).rows.find(r=>r.id==='CONSOLE').actual,'desktop, mobile: []')
  // HTTP is not a check of a web run, so it cannot be a label there.
  f.obs({log:'R1 saved\nR2, HTTP: 400\nDESKTOP 1440: ok\n'+rest,rows:all})
  assert.match(problems(f.finish(2)).R2,/names HTTP, which is not a check of this run/)
  // Contexts grouped after a single ID are a value, not labels.
  f.obs({log:'R1 desktop, mobile: saved\nR2 desktop, mobile: 400\nDESKTOP 1440: ok\n'+rest,rows:all})
  const report = f.finish(0)
  assert.equal(report.rows[0].actual,'desktop, mobile: saved')
})

test('a repair lists every problem that is already knowable, once', t => {
  const f = setup(t)
  f.write('save.txt','action: click Save\nsaved')
  // Duplicate row, a row file with wrong action and actual, a missing label,
  // an invalid status and a missing shared action, all in one answer.
  f.obs({log:'R1 201',rows:[row('R1',undefined,{file:'save.txt',action:'other',actual:'lost'}),row('R1'),
    {id:'R2',status:'PASSED'},row('HTTP')]})
  const p = problems(f.finish(2))
  assert.deepEqual(Object.keys(p),['observations.json','R1','R2','HTTP'])
  assert.match(p['observations.json'],/R1 appears more than once/)
  assert.match(p.R1,/does not contain the exact action text.*R1: actual does not occur/)
  assert.match(p.R2,/Status must be.*Missing action.*R2: no log line starts with R2/)
  assert.match(p.HTTP,/HTTP: no log line starts with HTTP/)
  // A broken log hides only the consequences, not the rows' own problems.
  f.obs({log:'',rows:[{id:'R1',status:'PASS'},row('R2'),row('HTTP')]})
  assert.deepEqual(problems(f.finish(2)),{log:'log must be the probe output pasted as one non-empty string',
    R1:'Missing action or actual: add action to the row, or one top-level action for all rows resting on the log.'})
})

test('a shell probe can save the log as logFile, bound to the copy sealed in the report', t => {
  const f = setup(t)
  const log = 'R1 POST -> 201\nR2, HTTP: bad JSON -> 400; GET -> 200\n'
  f.write('probe.txt',log)
  f.obs({logFile:'probe.txt',action:'node probe.mjs > probe.txt',pass:['R1','R2','HTTP']})
  const report = f.finish(0)
  assert.deepEqual(report.rows.slice(0,2).map(r=>[r.id,r.status,r.action,r.file,r.lines,r.actual]),
    [['R1','PASS','node probe.mjs > probe.txt','proof-log.txt',[1,1],'POST -> 201'],
     ['R2','PASS','node probe.mjs > probe.txt','proof-log.txt',[2,2],'bad JSON -> 400; GET -> 200']])
  assert.equal(f.read('proof-log.txt'),log)
  // The sealed copy is what replay checks. Editing the source changes nothing,
  // editing the copy invalidates the run.
  f.write('probe.txt','R1 POST -> 500\n')
  assert.deepEqual(f.call(0,'replay',f.dir),report)
  f.write('proof-log.txt',log.replace('201','500'))
  assert.match(f.call(2,'replay',f.dir).reason,/changed/)
})

test('logFile follows the same rules as log', t => {
  const f = setup(t)
  const pass = ['R1','R2','HTTP'], good = 'R1 201\nR2 400\nHTTP 404 for /x\n'
  const refused = name => problems(f.finish(2)).logFile ?? JSON.stringify(f.finish(2).repair)
  for (const name of ['../probe.txt','sub/probe.txt','probe.json','',42]) {
    f.obs({logFile:name,action:'probe',pass})
    assert.match(refused(),/directly inside the run directory/)
  }
  for (const name of ['suite.log','scope.log','proof-log.txt']) {
    f.obs({logFile:name,action:'probe',pass})
    assert.match(refused(),/name Proof writes itself/)
  }
  writeFileSync(join(f.home,'outside.txt'),good)
  symlinkSync(join(f.home,'outside.txt'),join(f.dir,'link.txt'))
  linkSync(join(f.home,'outside.txt'),join(f.dir,'hard.txt'))
  mkdirSync(join(f.dir,'folder.txt'))
  f.write('empty.txt',' \n')
  f.write('binary.txt',Buffer.from([0x52,0x31,0x20,0xff,0x0a]))
  f.write('huge.txt','R1 '+'x'.repeat(4*1024*1024))
  for (const name of ['missing.txt','link.txt','hard.txt','folder.txt','empty.txt','binary.txt','huge.txt']) {
    f.obs({logFile:name,action:'probe',pass})
    const open = f.finish(2)
    assert.deepEqual(open.repair.map(r=>r.id),['logFile'],name)
    assert.match(open.repair[0].problem,/missing, empty, a link, over 4 MiB or not UTF-8/)
  }
  // Copied suite output cannot become the log, and the log cannot double as a row's file.
  f.write('copy.txt',f.read('suite.log'))
  f.obs({logFile:'copy.txt',rows:[row('R1',undefined,{actual:'1 passed'}),row('R2',undefined,{actual:'pass 1'}),row('HTTP',undefined,{actual:'fail 0'})]})
  assert.match(problems(f.finish(2)).R1,/log repeats the captured suite/)
  f.write('probe.txt',good)
  f.obs({logFile:'probe.txt',action:'probe',pass:['R2','HTTP'],rows:[row('R1',undefined,{file:'probe.txt',actual:'R1 201'})]})
  assert.match(problems(f.finish(2)).R1,/probe\.txt is the shared log/)
  // A browser probe pasted as log joins the shell probe's file in one sealed copy.
  f.obs({logFile:'probe.txt',log:'R1 again 201',action:'probe',pass})
  assert.match(problems(f.finish(2)).R1,/2 different lines labelled R1/)
  f.write('probe.txt','R2 400\nHTTP 404 for /x')
  f.obs({logFile:'probe.txt',log:'R1 201',action:'probe',pass:['R2','HTTP'],rows:[row('R1',undefined,{actual:'R1 201',output:'R1 201'})]})
  assert.match(problems(f.finish(2)).R1,/repeats the shared log/)
  f.obs({logFile:'probe.txt',log:'R1 201',action:'probe',pass})
  const report = f.finish(0)
  assert.equal(f.read('proof-log.txt'),'R2 400\nHTTP 404 for /x\nR1 201\n')
  assert.deepEqual(report.rows[0].lines,[3,3])
})

test('pass asserts each ID explicitly and still needs its labelled line', t => {
  const f = setup(t)
  const log = 'R1 201\nR2 400\nHTTP 404 for /x'
  // Nothing defaults to PASS: an ID left out of pass and rows has no row.
  f.obs({log,action:'probe',pass:['R1','R2']})
  assert.match(problems(f.finish(2)).HTTP,/HTTP: no row/)
  // A listed ID without its own line, or with only another check's line, is a repair item.
  f.obs({log:'R1 201\nHTTP 404',action:'probe',pass:['R1','R2','HTTP']})
  assert.match(problems(f.finish(2)).R2,/no log line starts with R2/)
  f.obs({action:'probe',pass:['R1','R2','HTTP']})
  assert.match(problems(f.finish(2)).R1,/Missing evidence file/)
  // Twice, unknown, generated or malformed entries are refused.
  for (const [extra,pattern] of [[{rows:[row('R1','FAIL')]},/R1 appears more than once/],
      [{pass:['R1','R1','R2','HTTP']},/R1 appears more than once/],[{pass:['R1','R2','HTTP','R9']},/"R9" is not a check/],
      [{pass:['R1','R2','HTTP','SUITE']},/generated by Proof/],[{pass:'R1,R2,HTTP'},/pass must be a list/]]) {
    f.obs({log,action:'probe',pass:['R1','R2','HTTP'],...extra})
    assert.match(problems(f.finish(2))['observations.json'],pattern)
  }
  // Without a shared action every listed ID is a repair item naming the fix.
  f.obs({log,pass:['R1','R2','HTTP']})
  assert.match(problems(f.finish(2)).R1,/one top-level action/)
  // A row's own action wins over the shared one, and FAIL rows sit beside pass.
  f.obs({log,action:'probe',pass:['R1','HTTP'],rows:[{id:'R2',status:'FAIL'}]})
  const report = f.finish(1)
  assert.deepEqual(report.rows.slice(0,2).map(r=>[r.status,r.action,r.actual]),[['PASS','probe','201'],['FAIL','probe','400']])
})
