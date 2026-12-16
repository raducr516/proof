import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { evaluate } from '../skills/proof/scripts/verdict.mjs'

test('o dovadă lipsă sau inconsistentă nu poate produce PASS', t => {
  const { dir, brief: b } = fixture(t)
  writeFileSync(join(dir, 'ok.txt'), 'observație directă')
  writeFileSync(join(dir, 'empty.txt'), '  ')
  symlinkSync('ok.txt', join(dir, 'link.txt'))
  const row = id => ({ id, action: 'test', actual: 'observat', status: 'PASS', file: 'ok.txt' })
  const suite = { ...row('SUITE'), exitCode: 0 }
  const run = (rs, patch = {}) => evaluate({ ...b, ...patch }, { run: 'a', rows: rs }, dir).status
  const all = [row('R1'), suite, row('SCOPE')]
  assert.equal(run(all), 'PASS')
  assert.equal(run(all, { ui: true }), 'INCOMPLETE')
  assert.equal(run(all, { base: null }), 'INCOMPLETE')
  assert.equal(run([]), 'INCOMPLETE')
  for (const patch of [
    { file: 'none.txt' }, { file: 'empty.txt' }, { file: '../ok.txt' },
    { file: 'link.txt' }, { file: 'brief.json' }, { action: '' }, { actual: '' },
    { status: 'SKIP' }, { status: 'INCOMPLETE' }
  ]) assert.equal(run([{ ...row('R1'), ...patch }, suite, row('SCOPE')]), 'INCOMPLETE')
  assert.equal(run([row('R1'), row('SUITE'), row('SCOPE')]), 'INCOMPLETE')
  assert.equal(run([row('R1'), { ...suite, exitCode: 1 }, row('SCOPE')]), 'FAIL')
  assert.equal(run([{ ...row('R1'), status: 'FAIL' }]), 'FAIL')
  assert.equal(run([{ ...row('R1'), status: 'FAIL', file: 'none.txt' }]), 'INCOMPLETE')
})

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'proof-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'tests.log'), 'rezultat valid')
  const brief = { run: 'a', base: 'abc123', scope: 'formular', ui: false,
    requirements: [{ id: 'R1', quote: 'Salvează', expect: 'Date păstrate' }] }
  const suite = { id: 'SUITE', action: 'node --test', actual: 'test executat',
    status: 'PASS', file: 'tests.log', exitCode: 0 }
  const run = patch => evaluate(brief, { run: 'a', rows: [{ ...suite, ...patch }] }, dir)
  return { dir, brief, suite, run }
}

test('respinge fișiere binare, directoare și FIFO', t => {
  const { dir, run } = fixture(t)
  writeFileSync(join(dir, 'nul.txt'), 'a\0b')
  writeFileSync(join(dir, 'invalid.txt'), Buffer.from([0x61, 0xff]))
  mkdirSync(join(dir, 'folder.txt'))
  const files = ['folder.txt', 'nul.txt', 'invalid.txt']
  if (process.platform !== 'win32') {
    execFileSync('mkfifo', [join(dir, 'pipe.txt')])
    files.push('pipe.txt')
  }
  for (const file of files) assert.equal(run({ file }).rows[1].status, 'INCOMPLETE', file)
})

test('INCOMPLETE păstrează motivul unui blocaj chiar cu cod nenul', t => {
  const { run } = fixture(t)
  const patch = { status: 'INCOMPLETE', actual: 'Comandă blocată', file: null, exitCode: 1 }
  assert.equal(run(patch).rows[1].actual, patch.actual)
  assert.equal(run(patch).status, 'INCOMPLETE')
  assert.equal(run({ ...patch, actual: ' ' }).rows[1].actual, 'Motiv absent')
})

test('SUITE păstrează codul valid și FAIL are prioritate față de verificările omise', t => {
  const { run, suite } = fixture(t)
  for (const exitCode of [null, '0', -1, 0.1, true]) {
    const row = run({ exitCode }).rows[1]
    assert.equal(row.status, 'INCOMPLETE')
    assert.equal(row.actual, 'Cod de ieșire invalid')
  }
  for (const exitCode of [0, 1, 127]) {
    const result = run({ exitCode })
    assert.deepEqual(result.rows[1], { ...suite, quote: '', expect: 'Testele relevante trec',
      exitCode, status: exitCode === 0 ? 'PASS' : 'FAIL' })
    assert.equal(result.status, exitCode === 0 ? 'INCOMPLETE' : 'FAIL')
  }
  assert.equal(run({ status: 'FAIL', exitCode: 0 }).status, 'FAIL')
})
