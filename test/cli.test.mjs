import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../skills/proof/scripts/proof.mjs', import.meta.url))

function check(args, code, status, cwd) {
  const p = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8', timeout: 5000 })
  assert.ifError(p.error)
  assert.equal(p.status, code, p.stderr)
  assert.equal(p.stderr, '')
  assert.equal(JSON.parse(p.stdout).status, status)
  return p.stdout
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'proof-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const run = basename(dir)
  const write = (file, data) => writeFileSync(join(dir, file), JSON.stringify(data))
  const brief = { run, ui: false, base: 'abc', scope: 'demo',
    requirements: [{ id: 'R1', quote: 'Salvează', expect: 'Persistă' }] }
  const rows = ['R1', 'SUITE', 'SCOPE'].map(id => ({
    id, status: 'PASS', action: 'test', actual: 'ok', file: 'log.txt', exitCode: 0
  }))
  return { dir, run, write, brief, rows }
}

test('CLI furnizează JSON pentru toate cele trei verdicte', t => {
  const { dir, run, write, brief, rows } = fixture(t)
  check([dir], 2, 'INCOMPLETE')
  write('brief.json', brief)
  write('observations.json', { run, rows })
  check([dir], 2, 'INCOMPLETE')
  writeFileSync(join(dir, 'log.txt'), 'test')
  check([dir], 0, 'PASS')
  rows[0].status = 'FAIL'
  write('observations.json', { run, rows })
  check([dir], 1, 'FAIL')
  writeFileSync(join(dir, 'observations.json'), '{')
  check([dir], 2, 'INCOMPLETE')
})

function invalid(args, reason) {
  const report = JSON.parse(check(args, 2, 'INCOMPLETE'))
  assert.deepEqual(report.rows, [])
  assert.match(report.reason, reason)
}

test('CLI explică argumentele greșite, structurile invalide și rulările amestecate', t => {
  const { dir, run, write, brief, rows } = fixture(t)
  for (const args of [[], [''], [dir, dir]]) invalid(args, /Director de rulare/)
  write('brief.json', null)
  invalid([dir], /brief.json|Structură/)
  write('brief.json', { ...brief, run: 'other' })
  write('observations.json', { run: 'other', rows })
  invalid([dir], /altei rulări/)
  write('brief.json', brief)
  invalid([dir], /identificator/)
  write('observations.json', { run, rows: [null] })
  invalid([dir], /Observație/)
})

test('CLI refuză linkuri, UTF-8 invalid și FIFO', t => {
  const { dir, run, write, brief, rows } = fixture(t)
  write('brief.json', brief)
  write('source.json', { run, rows })
  const path = join(dir, 'observations.json')
  symlinkSync('source.json', path)
  invalid([dir], /observations.json/)
  rmSync(path)
  const bytes = Buffer.from(JSON.stringify({ run, rows }))
  bytes[bytes.indexOf('ok')] = 255
  writeFileSync(path, bytes)
  invalid([dir], /observations.json/)
  if (process.platform !== 'win32') {
    rmSync(path)
    execFileSync('mkfifo', [path])
    invalid([dir], /observations.json/)
  }
})

test('CLI emite același JSON din alt director și tratează comenzile ca text', t => {
  const { dir, run, write, brief, rows } = fixture(t)
  const marker = join(dir, 'executed')
  rows[1].action = 'touch "' + marker + '"'
  write('brief.json', brief)
  write('observations.json', { run, rows })
  writeFileSync(join(dir, 'log.txt'), rows[1].action)
  const output = check([dir], 0, 'PASS')
  assert.equal(check(['.'], 0, 'PASS', dir), output)
  assert.equal(JSON.parse(output).rows[1].action, rows[1].action)
  assert.equal(existsSync(marker), false)
})
