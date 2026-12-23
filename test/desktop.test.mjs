import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './helpers.mjs'

const sizes = ['1280x800','1024x700']
const app = {ui:true,profile:'desktop',windows:sizes,windowSource:'src-tauri/tauri.conf.json',
  requirements:[{id:'R1',quote:'Save',expect:'saved'},{id:'R2',quote:'Refuse x',expect:'refused'}]}
function run(t, log, pass = ['R1','R2','DESKTOP','CONSOLE'], patch = {}) {
  const f = fixture(t,{patch:{...app,...patch}})
  f.init(); f.exec()
  f.write('observations.json',{run:f.run,action:'node probe.mjs',log,pass})
  return f
}
const row = (report, id) => report.rows.find(r => r.id === id)

test('a desktop app gets PASS with DESKTOP and CONSOLE and no MOBILE', t => {
  const f = fixture(t,{patch:app}), started = f.init()
  assert.deepEqual(started.lines,['R1 <value>','R2 <value>','DESKTOP 1280x800: <value> | 1024x700: <value>','CONSOLE <value>'])
  const done = run(t,'R1 saved\nR2 refused\nDESKTOP 1280x800: saved | 1024x700: saved\nCONSOLE []')
  const report = done.finish(0,'--md')
  assert.deepEqual(report.rows.map(r=>r.id),['R1','R2','SUITE','SCOPE','DESKTOP','CONSOLE'])
  assert.equal(row(report,'DESKTOP').expect,'Usable flow in the app window at 1280 × 800, 1024 × 700')
  assert.match(row(report,'DESKTOP').quote,/tauri\.conf\.json/)
  assert.deepEqual(done.call(0,'replay',done.dir).rows,report.rows)
})
test('every window size needs its own value, however the size is written', t => {
  const at = line => run(t,`R1 saved\nR2 refused\nDESKTOP ${line}\nCONSOLE []`)
  for (const line of ['1280x800: saved','saved','1280x800: saved | 1440x900: saved']) {
    const open = at(line).finish(2)
    assert.deepEqual([open.sealed,open.repair.map(r=>r.id)],[false,['DESKTOP']],line)
    assert.match(JSON.stringify(open.repair),/no observed value for .*1024x700/)
  }
  for (const line of ['1280 × 800: saved | 1024×700: saved','1280x800, 1024x700: saved']) at(line).finish(0)
  const one = log => run(t,'R1 saved\nR2 refused\nDESKTOP '+log+'\nCONSOLE []',undefined,{windows:['1280x800']})
  one('1280x800: saved').finish(0)
  one('saved').finish(2)
})
test('DESKTOP comes from requirement lines only when they show every size, CONSOLE never does', t => {
  const at = (r2, pass = ['R1','R2','CONSOLE']) => run(t,'R1 1280x800, 1024x700: saved\nR2 '+r2+'\nCONSOLE []',pass)
  assert.equal(row(at('1280x800: refused | 1024x700: refused').finish(0),'DESKTOP').actual,'1280x800, 1024x700 shown by R1, R2')
  at('refused').finish(0)
  assert.deepEqual(at('1280x800: refused').finish(2).repair.map(r=>r.id),['DESKTOP'])
  assert.deepEqual(run(t,'R1 1280x800, 1024x700: saved\nR2 refused',['R1','R2']).finish(2).repair.map(r=>r.id),['CONSOLE'])
})
test('sizes and their source are required, valid and only for desktop', t => {
  for (const [patch,reason] of [
    [{windows:undefined},/windows must list/], [{windows:[]},/windows must list/], [{windows:['1280']},/windows must list/],
    [{windows:['0x800']},/windows must list/], [{windows:['1280x800','1280x800']},/windows must list/],
    [{windowSource:' '},/windowSource missing/], [{windowSource:undefined},/windowSource missing/],
    [{profile:'web'},/require the desktop profile/], [{profile:undefined},/require the desktop profile/]
  ]) {
    const f = fixture(t,{patch:{...app,...patch}})
    assert.match(f.call(2,'init',f.dir).reason,reason)
  }
})
