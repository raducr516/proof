import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './helpers.mjs'

const two = [{id:'R1',quote:'Save',expect:'saved'},{id:'R2',quote:'Refuse x',expect:'refused'}]
function run(t, profile, log, extra = {}) {
  const f = fixture(t,{patch:{profile,options:[],...(profile === 'cli' && {variants:[]}),requirements:two}})
  f.init(); f.exec()
  f.write('observations.json',{run:f.run,action:'node probe.mjs',log,pass:['R1','R2'],...extra})
  return f
}
const row = (report, id) => report.rows.find(r => r.id === id)

test('EXIT and HTTP come from requirement lines that show valid and invalid input', t => {
  for (const [profile,id,log,actual] of [
    ['cli','EXIT','R1 saved, exit 0\nR2 x: refused, exit 2','R1: exit 0 | R2: exit 2'],
    ['cli','EXIT','R1 exit code 0\nR2 bad: "no" status=3 | good: exit 0','R1: exit 0 | R2: exit 3'],
    ['api','HTTP','R1 saved, HTTP 201\nR2 x: 400 {"error":"no"} | y: HTTP 404','R1: HTTP 201 | R2: HTTP 400']
  ]) {
    const f = run(t,profile,log), report = f.finish(0)
    assert.equal(row(report,id).actual,actual)
    assert.deepEqual(f.call(0,'replay',f.dir).rows,report.rows)
  }
})
test('a status that was not shown, or a server error, is asked for', t => {
  for (const [profile,id,log] of [
    ['cli','EXIT','R1 saved, exit 0\nR2 refused'],
    ['cli','EXIT','R1 saved\nR2 refused, exit 2'],
    ['cli','EXIT','R1 0 rows\nR2 2 rows'],
    ['api','HTTP','R1 saved, HTTP 200\nR2 refused: 100 items'],
    ['api','HTTP','R1 saved, HTTP 200\nR2 a: 400 | b: 500']
  ]) {
    const open = run(t,profile,log).finish(2)
    assert.deepEqual([open.sealed,open.repair.map(r=>r.id)],[false,[id]],log)
  }
})
test('a separate line or row still counts, and a failed requirement is not hidden behind PASS', t => {
  const log = 'R1 saved, exit 0\nR2 x: refused, exit 2'
  // The agent printed a line for it but did not claim it.
  assert.deepEqual(run(t,'cli',log+'\nEXIT 0 and 2').finish(2).repair.map(r=>r.id),['EXIT'])
  assert.equal(row(run(t,'cli',log,{rows:[{id:'EXIT',status:'INCOMPLETE',actual:'not run'}]}).finish(2),'EXIT').actual,'not run')
  const failed = run(t,'cli',log,{pass:['R1'],rows:[{id:'R2',status:'FAIL'}]}).finish(1)
  assert.match(row(failed,'EXIT').actual,/See R2, which failed/)
  assert.equal(row(failed,'EXIT').status,'INCOMPLETE')
  // While a requirement needs repair only that one is named.
  assert.deepEqual(run(t,'cli','R1 saved, exit 0\nother',{}).finish(2).repair.map(r=>r.id),['R2'])
})
test('viewports come from requirement lines only when all of them name both', t => {
  const at = r2 => run(t,'web','R1 desktop: saved | mobile: saved\nR2 '+r2+'\nCONSOLE none',{pass:['R1','R2','CONSOLE']})
  assert.match(row(at('desktop, mobile: refused').finish(0),'MOBILE').actual,/R1, R2/)
  assert.equal(at('no viewport involved').finish(0).status,'PASS')
  assert.deepEqual(at('desktop: refused').finish(2).repair.map(r=>r.id),['DESKTOP','MOBILE'])
  assert.deepEqual(run(t,'web','R1 desktop, mobile: a\nR2 b').finish(2).repair.map(r=>r.id),['CONSOLE'])
})
