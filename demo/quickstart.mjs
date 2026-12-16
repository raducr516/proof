// Local, self-contained example. All project writes are inside the disposable fixture.
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

const cli = fileURLToPath(new URL('../skills/proof/scripts/proof.mjs',import.meta.url))
const cwd = mkdtempSync(join(tmpdir(),'proof-fixture-'))
const dir = mkdtempSync(join(tmpdir(),'proof-demo-'))
const run = basename(dir)
const git = (...args) => execFileSync('git',args,{cwd})
const write = (name,data) => writeFileSync(join(dir,name),JSON.stringify(data))
function proof(code,...args) {
  const result = spawnSync(process.execPath,[cli,...args],{cwd,encoding:'utf8'})
  assert.equal(result.status,code,result.stderr || result.stdout)
  return JSON.parse(result.stdout)
}

try {
  const target = join(cwd,'validator.mjs')
  writeFileSync(target,"export const validate = email => email.includes('@')\n")
  writeFileSync(join(cwd,'validator.test.mjs'),`import test from 'node:test'
import assert from 'node:assert/strict'
import { validate } from './validator.mjs'
test('accept a valid address', () => assert.equal(validate('a@example.invalid'), true))
`)
  git('init','-q')
  git('add','-f','.')
  git('-c','user.name=Proof','-c','user.email=test@example.invalid','commit','-qm','Baseline')
  writeFileSync(target,'export const validate = email => email.length > 0\n')
  write('brief.json',{run,ui:false,base:'HEAD',level:'standard',pdf:'issues',evidence:'selected',
    scope:'Only validator.mjs',allowedPaths:['validator.mjs'],
    requirements:[{id:'R1',quote:'Reject abc',expect:'Return false'}]})
  proof(0,'init',dir)
  proof(0,'exec',dir,'--',process.execPath,'--test','validator.test.mjs')
  const action = "validate('abc')"
  const actual = execFileSync(process.execPath,['--input-type=module','-e',
    "import { validate } from './validator.mjs'; console.log(validate('abc'))"],{cwd,encoding:'utf8'}).trim()
  writeFileSync(join(dir,'validation.txt'),action+'\n'+actual+'\n')
  write('observations.json',{run,rows:[{id:'R1',action,actual,file:'validation.txt',
    status:actual==='false'?'PASS':'FAIL'}]})
  const report = proof(1,dir,'--md','--html')
  assert.deepEqual(report.rows.map(r=>[r.id,r.status]),[['R1','FAIL'],['SUITE','PASS'],['SCOPE','PASS']])
  assert.deepEqual(proof(1,'replay',dir),JSON.parse(readFileSync(join(dir,'report.json'),'utf8')))
  console.log('Expected FAIL reproduced. The suite passes, but the validator accepts abc.')
  for (const warning of report.warnings) console.log(warning)
  for (const file of ['report.json',...report.files]) console.log(join(dir,file))
} finally {
  rmSync(cwd,{recursive:true,force:true})
}
