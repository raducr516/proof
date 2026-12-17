import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { evaluate } from '../skills/proof/scripts/verdict.mjs'
import { fixture } from './helpers.mjs'

test('missing, reused, unrelated or inconsistent proof cannot confirm a requirement', t => {
  const f = fixture(t)
  f.observe()
  const row = patch => evaluate(f.b,{run:f.run,rows:[{...f.r,...patch}]},f.dir).rows[0]
  assert.equal(row({}).status,'PASS')
  for (const file of ['none.txt','../save.txt','brief.json','']) assert.equal(row({file}).status,'INCOMPLETE')
  for (const patch of [{action:''},{actual:''},{actual:'wrong'},{status:'SKIP'},{screenshot:'missing.png'}])
    assert.equal(row(patch).status,'INCOMPLETE')
  for (const content of ['  ','ok','wrong',Buffer.from([0xff]),'a\0b']) {
    f.write('save.txt',content)
    assert.equal(row({}).status,'INCOMPLETE')
  }
  f.observe()
  const b = {...f.b,requirements:[...f.b.requirements,{id:'R2',quote:'Reload',expect:'saved'}]}
  const report = evaluate(b,{run:f.run,rows:[f.r,{...f.r,id:'R2'}]},f.dir)
  assert.equal(report.rows[0].status,'INCOMPLETE')
  assert.equal(report.rows[1].status,'INCOMPLETE')
})
test('real failure outranks omissions, ambiguous conditions remain visible', t => {
  const f = fixture(t)
  f.observe()
  const o = {run:f.run,rows:[{...f.r,status:'FAIL'}]}
  assert.equal(evaluate(f.b,o,f.dir).status,'FAIL')
  f.b.requirements[0].ambiguous = true
  assert.equal(evaluate(f.b,o,f.dir).rows[0].status,'INCOMPLETE')
})
test('reject binary, links, directories and FIFO', t => {
  const f = fixture(t)
  f.observe()
  mkdirSync(join(f.dir,'folder.txt'))
  symlinkSync('save.txt',join(f.dir,'link.txt'))
  const files = ['folder.txt','link.txt']
  if (process.platform !== 'win32') {
    execFileSync('mkfifo',[join(f.dir,'pipe.txt')])
    files.push('pipe.txt')
  }
  for (const file of files) {
    const row = evaluate(f.b,{run:f.run,rows:[{...f.r,file}]},f.dir).rows[0]
    assert.equal(row.status,'INCOMPLETE')
  }
})
test('partial observations keep valid supporting fields', t => {
  const f = fixture(t)
  f.observe()
  const o = {run:f.run,rows:[{...f.r,status:'INCOMPLETE',actual:'Blocked'}]}
  const row = evaluate(f.b,o,f.dir).rows[0]
  assert.equal(row.action,f.r.action)
  assert.equal(row.file,'save.txt')
  assert.equal(row.actual,'Blocked')
})
test('copied manual files and aliases cannot satisfy two requirements', t => {
  const f = fixture(t)
  f.observe()
  const b = {...f.b,requirements:[...f.b.requirements,{id:'R2',quote:'Reload',expect:'saved'}]}
  for (const file of ['copy.txt','SAVE.txt']) {
    f.write(file,f.read('save.txt'))
    const rows = [f.r,{...f.r,id:'R2',file}]
    const result = evaluate(b,{run:f.run,rows},f.dir)
    assert.deepEqual(result.rows.slice(0,2).map(r=>r.status),['INCOMPLETE','INCOMPLETE'])
  }
})
test('a copy of generated evidence cannot satisfy a manual check', t => {
  const f = fixture(t)
  f.init(); f.exec()
  f.observe([{...f.r,action:'node',actual:'passed'}])
  f.write('save.txt',f.read('suite.log'))
  const open = f.finish(2)
  assert.equal(open.sealed,false)
  assert.match(open.repair.find(r=>r.id==='R1').problem,/more than one check or repeats another file/)
})
test('a screenshot and a direct image cannot reuse identical bytes', t => {
  const f = fixture(t)
  f.observe()
  const b = {...f.b,requirements:[...f.b.requirements,{id:'R2',quote:'Reload',expect:'saved'}]}
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
  f.write('first.png',png)
  f.write('second.png',png)
  const rows = [{...f.r,screenshot:'first.png'},{...f.r,id:'R2',file:'second.png'}]
  assert.deepEqual(evaluate(b,{run:f.run,rows},f.dir).rows.slice(0,2).map(r=>r.status),['PASS','INCOMPLETE'])
})
test('a repeated optional screenshot never masks a failure supported by independent logs', t => {
  const f = fixture(t)
  f.observe()
  f.write('mobile.txt','tap Save\nblocked')
  f.write('first.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'))
  const rows = [
    {...f.r,screenshot:'first.png'},
    {id:'MOBILE',status:'FAIL',action:'tap Save',actual:'blocked',file:'mobile.txt',screenshot:'first.png'}
  ]
  const result = evaluate({...f.b,ui:true},{run:f.run,rows},f.dir)
  assert.equal(result.status,'FAIL')
  assert.equal(result.rows.find(row=>row.id==='MOBILE').status,'FAIL')
  assert.equal(result.rows.filter(row=>row.screenshot).length,1)
})
test('rejected evidence names the exact reason so the agent can repair it once', t => {
  const f = fixture(t)
  f.observe()
  const row = patch => evaluate(f.b,{run:f.run,rows:[{...f.r,...patch}]},f.dir).rows[0].actual
  assert.match(row({actual:'wrong'}),/R1: actual does not occur in the output in save\.txt/)
  assert.match(row({action:'other action'}),/save\.txt does not contain the exact action text/)
  assert.match(row({file:'none.txt'}),/none\.txt is missing, empty or unreadable/)
  assert.match(row({file:'../save.txt'}),/name must use letters, digits/)
  assert.match(row({file:''}),/Missing evidence file/)
  assert.match(row({action:''}),/Missing action or actual/)
  const b = {...f.b,requirements:[...f.b.requirements,{id:'R2',quote:'Reload',expect:'saved'}]}
  const rows = evaluate(b,{run:f.run,rows:[f.r,{...f.r,id:'R2'}]},f.dir).rows
  assert.match(rows[0].actual,/save\.txt is attached to more than one check/)
})
