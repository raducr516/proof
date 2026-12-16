import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, renameSync, rmSync, symlinkSync, writeFileSync, mkdtempSync } from 'node:fs'
import { basename, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fixture } from './helpers.mjs'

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
  for (const rows of [[null],[f.r,f.r],[{id:'SUITE'}],[{id:'SCOPE'}]]) {
    const g = fixture(t)
    g.init(); g.observe(rows)
    assert.match(g.finish(2).reason,/Observation|generated/)
  }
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
  h.init(); h.observe([]); h.finish(2)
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
