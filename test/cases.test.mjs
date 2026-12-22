import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './helpers.mjs'

const requirement = {id:'R1',quote:'Exit 3 if any row was skipped',expect:'exit 3',cases:['text','--json']}
function run(t, line, extra = {}, patch = {}) {
  const f = fixture(t,{patch:{requirements:[{...requirement,...patch}]}})
  f.init(); f.exec()
  f.write('observations.json',{run:f.run,action:'node probe.mjs',log:line,pass:['R1'],...extra})
  return f
}
test('a check passes only when every named case has its own value', t => {
  for (const line of ['R1 text: exit 3 | --json: exit 3','R1 text, --json: exit 3','R1: Text: 3 | with --json: 3'])
    assert.equal(run(t,line).finish(0).status,'PASS',line)
  for (const [line,missing] of [['R1 text: exit 3','--json'],['R1 text: exit 3 | --json:','--json'],
    ['R1: exit 3','text, --json'],['R1 context: 3 | --json-lines: 3','text, --json'],['R1 tested text and --json','text, --json']]) {
    const open = run(t,line).finish(2)
    assert.equal(open.sealed,false)
    assert.ok(open.repair[0].problem.includes('no observed value for '+missing+'.'),line+' → '+open.repair[0].problem)
  }
})
test('cases apply to separate output, stay out of the way of a failure and reach the report', t => {
  const row = output => ({log:undefined,pass:undefined,rows:[{id:'R1',status:'PASS',action:'run',actual:'exit 3',output}]})
  assert.equal(run(t,'',row('text: exit 3')).finish(2).sealed,false)
  assert.equal(run(t,'',row('text: exit 3\n--json: exit 3')).finish(0).status,'PASS')
  const f = run(t,'R1 text: exit 3 | --json: exit 0',{pass:undefined,rows:[{id:'R1',status:'FAIL'}]})
  assert.deepEqual(f.finish(1,'--md').rows[0].cases,['text','--json'])
  assert.match(f.read('report.md'),/\*\*Cases\*\* · text, --json/)
  run(t,'R1 text: exit 3',{pass:undefined,rows:[{id:'R1',status:'FAIL'}]}).finish(1)
  const g = run(t,'R1 text: exit 3 | --json: exit 3')
  g.finish(0)
  assert.equal(g.call(0,'diff',f.dir,g.dir).changes[0].change,'FAIL → PASS')
  const h = run(t,'R1 text: exit 3',{},{cases:['text']})
  h.finish(0)
  assert.equal(h.call(0,'diff',f.dir,h.dir).changes[0].change,'criteria changed')
})
test('init refuses unusable cases', t => {
  for (const cases of [[],['a','a'],['a|b'],['a:b'],[''],'text',[1]]) {
    const f = fixture(t,{patch:{requirements:[{...requirement,cases}]}})
    assert.match(f.call(2,'init',f.dir).reason,/R1: cases/)
  }
})
