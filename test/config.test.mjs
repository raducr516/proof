import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './helpers.mjs'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

test('creator preset, explicit persistence, precedence, no writing to project', t => {
  const f = fixture(t)
  const defaults = f.call(0,'config')
  assert.deepEqual(defaults,{level:'standard',pdf:'issues',evidence:'selected'})
  assert.equal(existsSync(join(f.home,'.proof')),false)
  f.call(0,'config','global','pdf=always','level=deep')
  const result = f.call(0,'config','project','level=quick')
  assert.deepEqual(result,{...defaults,pdf:'always',level:'quick'})
  f.call(2,'config','project','level=invalid')
  f.call(2,'config','global','command=touch')
  assert.deepEqual(f.call(0,'config'),result)
  assert.equal(f.vcs('status','--porcelain'),'')
  f.write('brief.json',{...f.b,level:'standard'})
  assert.equal(f.init().settings.level,'standard')
  assert.equal(f.call(0,'config').level,'quick')
})
test('on issues, automatic PDF falls back to HTML when no browser exists', t => {
  const f = fixture(t)
  f.init(); f.observe([{...f.r,status:'INCOMPLETE',actual:'Blocked'}],{suiteBlocker:'No local command'})
  const report = f.call(2,f.dir)
  assert.ok(report.files.includes('report.html') && report.warnings.length)
  assert.ok(f.read('report.html').includes('INCOMPLETE'))
})

test('one-run settings override stored preferences and keep an explicit suite blocker',t=>{
  const f = fixture(t,{patch:{pdf:'manual',evidence:'all'}})
  f.init()
  f.write('observations.json',{run:f.run,rows:[{id:'R1',status:'INCOMPLETE',actual:'Not checked'}],suiteBlocker:'No local command'})
  const result = f.call(2,f.dir)
  assert.equal(result.rows.find(r=>r.id==='SUITE').actual,'No local command')
  assert.equal(result.settings.evidence,'all')
  assert.equal(result.files,undefined)
  assert.equal(f.call(0,'config').pdf,'issues')
})
