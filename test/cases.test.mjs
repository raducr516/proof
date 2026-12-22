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
  for (const line of ['R1 text: exit 3 | --json: exit 3','R1 text, --json: exit 3','R1: Text: 3 | with --json: 3',
    'R1 text: a|b ; json out: 3','R1 text at 1:30, exit: 3 | JSON: 3','R1 text: 3\nR1 --json: 3'])
    assert.equal(run(t,line).finish(0).status,'PASS',line)
  for (const [line,missing] of [['R1 text: exit 3','--json'],['R1 text: exit 3 | --json:','--json'],
    ['R1: exit 3','text, --json'],['R1 context: 3 | jsonl: 3','text, --json'],['R1 tested text and --json','text, --json'],
    ['R1 text: 3\nother\nR1 --json: 3',null],['R1 text: 3\nR1: 4',"--json"]]) {
    const open = run(t,line).finish(2)
    assert.equal(open.sealed,false)
    if (!missing) { assert.match(open.repair[0].problem,/2 different lines labelled R1/); continue }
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
  // A single name is not a combination, so it asks for nothing.
  const h = run(t,'R1 exit 3',{},{cases:['text']})
  h.finish(0)
  assert.equal(h.call(0,'diff',f.dir,h.dir).changes[0].change,'criteria changed')
})
test('init refuses unusable cases', t => {
  for (const cases of [[],['a','a'],['a|b'],['a:b'],['a,b'],['a;b'],[''],'text',[1]]) {
    const f = fixture(t,{patch:{requirements:[{...requirement,cases}]}})
    assert.match(f.call(2,'init',f.dir).reason,/R1: cases/)
  }
})
test('init gives the lines to print, and printing them passes', t => {
  const f = fixture(t,{patch:{profile:'cli',options:[],variants:[],requirements:[requirement,{id:'R2',quote:'Fast',expect:'?',ambiguous:true},{id:'R3',quote:'Save',expect:'saved'}]}})
  assert.deepEqual(f.init().lines,['R1 text: <value, exit N> | --json: <value, exit N>','R3 <value, exit N>'])
})
test('a value printed under another label can be quoted, but not twice or from elsewhere', t => {
  const quoted = cases => ({pass:undefined,rows:[{id:'R1',status:'PASS',cases}]})
  const line = 'R1 default: 20 items | limit=500: 100 items', patch = {cases:['default','limit above 100']}
  assert.match(run(t,line,{},patch).finish(2).repair[0].problem,/no observed value for limit above 100.*"cases"/)
  assert.equal(run(t,line,quoted({'limit above 100':'limit=500: 100 items'}),patch).finish(0).status,'PASS')
  for (const cases of [{'limit above 100':'100 of 114'},{default:'100 items','limit above 100':'100 items'},'limit=500'])
    assert.equal(run(t,line,quoted(cases),patch).finish(2).sealed,false)
  // Names that differ only in punctuation are compared exactly.
  assert.match(run(t,'R1 1: a | 1: b',{},{cases:['1','-1']}).finish(2).repair[0].problem,/no observed value for -1\./)
})
test('variants are combined with every requirement that does not refuse them', t => {
  const requirements = [{id:'R1',quote:'Filter',expect:'filtered',cases:['--from','--to']},{id:'R2',quote:'Exit 3',expect:'3'},
    {id:'R3',quote:'Leave examples alone',expect:'no diff',variants:false}]
  const start = () => {
    const f = fixture(t,{patch:{variants:['text','--json'],requirements}})
    assert.deepEqual(f.init().lines,['R1 --from, text: <value> | --from, --json: <value> | --to, text: <value> | --to, --json: <value>',
      'R2 text: <value> | --json: <value>','R3 <value>'])
    f.exec()
    f.log = r1 => f.write('observations.json',{run:f.run,action:'probe',log:r1+'\nR2 text, json: 3\nR3 no diff',pass:['R1','R2','R3']})
    return f
  }
  const f = start()
  f.log('R1 --from, text: a | --from, --json: b | --to, text: c')
  assert.match(f.finish(2).repair[0].problem,/no observed value for --to, --json\./)
  f.log('R1 json --from: b | text --from: a | --to with text and json: c')
  assert.equal(f.finish(0).status,'PASS')
  const h = fixture(t,{patch:{variants:['text','--json'],requirements:[{...requirements[1],cases:['text','--json']}]}})
  assert.deepEqual(h.init().lines,['R2 text: <value> | --json: <value>'])
  const g = fixture(t,{patch:{profile:'cli',options:[]}})
  assert.match(g.call(2,'init',g.dir).reason,/variants missing/)
  for (const variants of ['text',['a','a'],['a|b']]) {
    g.write('brief.json',{...g.b,variants})
    assert.match(g.call(2,'init',g.dir).reason,/variants must be/)
  }
  g.write('brief.json',{...g.b,variants:[],requirements:[{...requirements[2],variants:true}]})
  assert.match(g.call(2,'init',g.dir).reason,/R3: variants can only be false/)
})
test('a requirement that names one option needs its value with each of the others', t => {
  const requirements = [{id:'R1',quote:'anything above 100 counts as 100',expect:'limit=500 returns 100'},
    {id:'R2',quote:'done must be true or false',expect:'400',cases:['maybe','empty']},
    {id:'R3',quote:'Unlimited titles',expect:'saved'},{id:'R4',quote:'limit and done and offset together',expect:'ok'},
    {id:'R5',quote:'offset defaults to 0',expect:'first task',options:false}]
  const options = ['done','limit','offset']
  const f = fixture(t,{patch:{options,requirements}})
  assert.deepEqual(f.init().lines,['R1 alone: <value> | with done: <value> | with offset: <value>',
    'R2 maybe: <value> | empty: <value> | with limit: <value> | with offset: <value>','R3 <value>','R4 <value>','R5 <value>'])
  f.exec()
  const log = r1 => f.write('observations.json',{run:f.run,action:'probe',log:r1+'\nR2 maybe, empty, with limit, with offset: 400\nR3 saved\nR4 ok\nR5 first',pass:['R1','R2','R3','R4','R5']})
  log('R1 alone: 100 | with offset: 100')
  assert.match(f.finish(2).repair[0].problem,/no observed value for with done\./)
  log('R1 alone: 100 | with offset: 100 | with done=true: 100')
  assert.equal(f.finish(0).status,'PASS')
  const g = fixture(t,{patch:{profile:'cli',variants:['text','--json'],options:['--from','--sort'],requirements:[{id:'R1',quote:'--sort hours',expect:'largest first'}]}})
  assert.deepEqual(g.init().lines,['R1 alone, text: <value, exit N> | alone, --json: <value, exit N> | with --from, text: <value, exit N> | with --from, --json: <value, exit N>'])
  for (const [patch,reason] of [[{profile:'api'},/options missing/],[{options:['a','a']},/options must be/],[{options:'limit'},/options must be/],
    [{requirements:[{id:'R1',quote:'a',expect:'b',options:true}]},/R1: options can only be false/]]) {
    const h = fixture(t,{patch})
    assert.match(h.call(2,'init',h.dir).reason,reason)
  }
})
