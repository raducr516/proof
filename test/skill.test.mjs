import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fixture } from './helpers.mjs'

const read = file=>readFileSync(new URL('../skills/proof/'+file,import.meta.url),'utf8')
const installer = fileURLToPath(new URL('../install.mjs',import.meta.url))

test('local installation keeps both agents explicit and refuses replacement', t=>{
  const f = fixture(t)
  for (const agent of ['codex','claude']) {
    const dir = execFileSync(process.execPath,[installer,agent,f.cwd],{encoding:'utf8'}).trim()
    const content = readFileSync(join(dir,'SKILL.md'),'utf8')
    assert.match(readFileSync(join(dir,'LICENSE'),'utf8'),/^MIT License/)
    assert.equal(content.includes('disable-model-invocation: true'),agent==='claude')
    assert.match(readFileSync(join(dir,'agents/openai.yaml'),'utf8'),/allow_implicit_invocation: false/)
    const help = execFileSync(process.execPath,[join(dir,'scripts/proof.mjs'),'--help'],{encoding:'utf8'})
    assert.ok(JSON.parse(help).usage.length)
    assert.notEqual(spawnSync(process.execPath,[installer,agent,f.cwd]).status,0)
    assert.equal(readFileSync(join(dir,'SKILL.md'),'utf8'),content)
    const typo = join(f.home,'typo')
    assert.match(spawnSync(process.execPath,[installer,agent,typo],{encoding:'utf8'}).stderr,/^Project folder not found: /)
    assert.equal(existsSync(typo),false)
  }
})
test('published skill example actually runs with fresh evidence and captured suite', t=>{
  const [brief,observations] = Array.from(read('SKILL.md').matchAll(/^```json\n([\s\S]*?)^```/gm), m=>JSON.parse(m[1]))
  const f = fixture(t)
  f.write('brief.json',{...brief,run:f.run})
  f.source('validator.mjs',"export const validate = x => x.includes('@')")
  f.init(); f.exec()
  const log = execFileSync(process.execPath,['--input-type=module','-e',
    "import {validate} from './validator.mjs'; console.log(\"R1 validate('abc') = \" + validate('abc'))"],{cwd:f.cwd,encoding:'utf8'})
  // The probe's output goes to the file named as logFile, and R1 is asserted only by its ID in pass.
  f.write(observations.logFile,log)
  assert.deepEqual(Object.keys(observations).sort(),['action','logFile','pass','run'])
  assert.deepEqual(observations.pass,['R1'])
  f.write('observations.json',{...observations,run:f.run})
  const report = f.finish(0)
  assert.deepEqual(report.rows.map(r=>[r.id,r.status]),[['R1','PASS'],['SUITE','PASS'],['SCOPE','PASS']])
  assert.equal(report.rows[0].actual,"validate('abc') = false")
})
