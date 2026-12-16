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
