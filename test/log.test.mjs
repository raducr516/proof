import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fixture } from './helpers.mjs'

// One probe prints a line per check, the agent pastes it once as `log`, and
// each row takes its excerpt from the line that starts with its ID.
const two = {requirements:[{id:'R1',quote:'Save',expect:'saved'},{id:'R2',quote:'Reload',expect:'kept'}]}
const ui = {ui:true,profile:'web',...two}
function setup(t, patch = two) {
  const f = fixture(t,{patch})
  f.init(); f.exec()
  f.log = (log, rows) => f.write('observations.json',{run:f.run,log,rows})
  return f
}
const pass = (id, extra) => ({id,status:'PASS',action:'probe both viewports',...extra})
const problems = open => open.repair.map(r=>r.id+' '+r.problem).join('\n')

test('labelled log lines supply each row its actual from one engine-written file', t => {
  const f = setup(t,ui)
  const log = 'R1 desktop: Saved | mobile: Saved\nR2: desktop: kept | mobile: kept\n' +
    'DESKTOP 1440x900: hit=<button>Save</button>\nMOBILE 390x844: hit=<button>Save</button>\nCONSOLE desktop: [] | mobile: []'
  f.log(log,['R1','R2','DESKTOP','MOBILE','CONSOLE'].map(id=>pass(id)))
  const report = f.finish(0)
  const row = id => report.rows.find(r=>r.id===id)
  assert.equal(row('R1').actual,'desktop: Saved | mobile: Saved')
  assert.equal(row('R2').actual,'desktop: kept | mobile: kept')
  assert.equal(row('CONSOLE').actual,'desktop: [] | mobile: []')
  assert.deepEqual(['R1','R2','DESKTOP','MOBILE','CONSOLE'].map(id=>[row(id).file,row(id).lines]),
    [1,2,3,4,5].map(n=>['proof-log.txt',[n,n]]))
  assert.equal(f.read('proof-log.txt'),log+'\n')
  assert.equal(new Set(report.rows.map(r=>r.sha256)).size,3)
  assert.deepEqual(report,f.call(0,'replay',f.dir))
  f.write('proof-log.txt',log.replace('kept','lost'))
  assert.match(f.call(2,'replay',f.dir).reason,/changed/)
})

test('a label is a whole leading token, so R1 never takes the line of R10', t => {
  const f = setup(t)
  f.log('R10 wrong\nR2 kept\nR1x also wrong',[pass('R1'),pass('R2')])
  const open = f.finish(2)
  assert.equal(open.sealed,false)
  assert.deepEqual(open.repair.map(r=>r.id),['R1'])
  assert.match(open.repair[0].problem,/R1.*no log line starts with R1/)
  f.log('R10 wrong\nR2 kept\n  R1:saved',[pass('R1'),pass('R2')])
  assert.equal(f.finish(0).rows[0].actual,'saved')
})

test('several different lines with one label, or a label without a result, need repair', t => {
  const f = setup(t)
  f.log('R1 saved\nR1 lost\nR2 kept',[pass('R1'),pass('R2')])
  assert.match(problems(f.finish(2)),/R1.*2 different lines labelled R1/)
  f.log('R1:\nR2 kept',[pass('R1'),pass('R2')])
  assert.match(problems(f.finish(2)),/R1.*no result after/)
  // An explicit actual picks one of them, and a line printed twice is still one observation.
  f.log('R1 click Save\nR1 saved\nR2 kept\nR2 kept',[pass('R1',{actual:'saved'}),pass('R2')])
  const report = f.finish(0)
  assert.deepEqual(report.rows.slice(0,2).map(r=>[r.actual,r.lines]),[['saved',[2,2]],['kept',[3,3]]])
})

test('an explicit actual must occur in the log, inside its own labelled line if there is one', t => {
  const f = setup(t)
  f.log('R1 desktop: Saved | mobile: Saved\nR2 kept',[pass('R1',{actual:'mobile: Saved'}),pass('R2',{actual:'missing'})])
  let open = f.finish(2)
  assert.deepEqual(open.repair.map(r=>r.id),['R2'])
  assert.match(open.repair[0].problem,/R2: actual does not occur in its line of the log/)
  // The action is not output, so it cannot supply the excerpt either.
  f.log('R1 Saved\nR2 kept',[pass('R1'),pass('R2',{action:'reload, expect lost',actual:'lost'})])
  assert.match(problems(f.finish(2)),/R2: actual does not occur/)
  // Without a label the excerpt may come from any line not labelled for another check.
  f.log('R1 Saved\nreload done\nfield: kept',[pass('R1'),pass('R2',{actual:'reload done field: kept'})])
  const report = f.finish(0)
  assert.deepEqual(report.rows[1].lines,[2,3])
  const g = setup(t)
  g.log('R1 Saved and kept',[pass('R1'),pass('R2',{actual:'kept'})])
  assert.match(problems(g.finish(2)),/R2: actual occurs only in lines labelled for other checks/)
})

test('two passing or failing rows cannot rest on the same excerpt, blocked rows need none', t => {
  const f = setup(t)
  f.log('desktop: Saved, kept after reload',[pass('R1',{actual:'Saved'}),pass('R2',{actual:'kept'})])
  const open = f.finish(2)
  assert.deepEqual(open.repair.map(r=>r.id),['R2'])
  assert.match(open.repair[0].problem,/R2: rests on the same log line as R1/)
  f.log('desktop: Saved, kept after reload',[pass('R1',{actual:'Saved'}),
    {id:'R2',status:'INCOMPLETE',action:'reload',actual:'Reload blocked by a dialog'}])
  const report = f.finish(2)
  assert.notEqual(report.sealed,false)
  assert.deepEqual(report.rows.slice(0,2).map(r=>[r.status,r.actual]),
    [['PASS','Saved'],['INCOMPLETE','Reload blocked by a dialog']])
  assert.equal(report.rows[1].file,undefined)
})

test('a blocked row may take its blocker from a labelled line', t => {
  const f = setup(t)
  f.log('R1 Saved\nR2 Timeout 3000ms waiting for reload',[pass('R1'),{id:'R2',status:'INCOMPLETE',action:'reload'}])
  const report = f.finish(2)
  assert.equal(report.rows[1].actual,'Timeout 3000ms waiting for reload')
  assert.deepEqual(report.rows[1].lines,[2,2])
})

test('copied suite output cannot become the shared log', t => {
  const f = setup(t)
  const suite = f.read('suite.log')
  for (const log of [suite, 'R1 saved\nR2 kept\n'+suite]) {
    f.log(log,[pass('R1',{actual:'1 passed'}),pass('R2',{actual:'kept'})])
    const open = f.finish(2)
    assert.deepEqual(open.repair.map(r=>r.id),['R1','R2'])
    assert.match(open.repair[0].problem,/log repeats the captured suite or scope log/)
  }
  // A multi-line excerpt taken from suite lines is copied, a labelled line is not.
  const lines = ['# tests 1','# suites 0']
  assert.ok(suite.includes(lines.join('\n')))
  f.log('R1 saved\n'+lines.join('\n'),[pass('R1'),pass('R2',{actual:lines.join(' ')})])
  assert.match(problems(f.finish(2)),/R2.*suite/)
})

test('own output and files still work beside the log and cannot repeat it', t => {
  const f = setup(t)
  f.write('save.txt','click Save\nsaved')
  f.log('R2 kept',[{...f.r},pass('R2')])
  assert.equal(f.finish(0).rows[0].file,'save.txt')
  const g = setup(t)
  g.log('R1 saved\nR2 kept',[pass('R1',{actual:'R1 saved',output:'R1 saved\nR2 kept'}),pass('R2')])
  assert.match(problems(g.finish(2)),/R1.*repeats the shared log/)
  g.log('R1 saved\nR2 kept',[pass('R1',{actual:'R2 kept',output:'R2 kept'}),pass('R2')])
  assert.match(problems(g.finish(2)),/R2: its log line repeats the output attached to R1/)
  g.log('R1 saved\nR2 kept',[pass('R1',{actual:'saved',output:'clicked\nsaved'}),pass('R2')])
  const report = g.finish(0)
  assert.deepEqual(report.rows.slice(0,2).map(r=>r.file),['proof-R1.txt','proof-log.txt'])
})

test('a missing or empty log names the rows that rely on it', t => {
  const f = setup(t)
  for (const log of ['',' \n',42]) {
    f.log(log,[pass('R1'),pass('R2')])
    const open = f.finish(2)
    assert.deepEqual(open.repair.map(r=>r.id),['log','R1','R2'])
  }
  f.write('observations.json',{run:f.run,rows:[pass('R1'),pass('R2')]})
  assert.match(problems(f.finish(2)),/R1 Missing evidence/)
  f.log('R1 saved\nR2 kept',[pass('R1',{file:'proof-log.txt'}),pass('R2')])
  assert.match(problems(f.finish(2)),/reserved/)
})

test('exports show each row its own log line, scrubbed, not the whole log', async t => {
  const f = setup(t,ui)
  const log = 'R1 desktop: Saved\nR2 desktop: kept\nDESKTOP first-line-only\nMOBILE Bearer abcsecret12345 at /Users/someone/app\n' +
    'CONSOLE errors: []\n' + 'filler\n'.repeat(40)
  f.log(log,['R1','R2','DESKTOP','MOBILE','CONSOLE'].map(id=>pass(id,{status:id==='MOBILE'?'FAIL':'PASS'})))
  f.finish(1,'--md')
  const md = readFileSync(join(f.dir,'report.md'),'utf8')
  const section = id => md.split('\n## ').find(s=>s.startsWith(id+'\n')) ?? ''
  assert.match(section('DESKTOP'),/proof-log\.txt line 3/)
  assert.match(section('DESKTOP'),/first-line-only/)
  assert.doesNotMatch(section('DESKTOP'),/R1 desktop|filler/)
  assert.match(section('MOBILE'),/redacted/)
  assert.doesNotMatch(md,/abcsecret|someone|filler/)
})
