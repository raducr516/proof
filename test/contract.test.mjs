import test from 'node:test'
import assert from 'node:assert/strict'
import { checks } from '../skills/proof/scripts/contract.mjs'

const r = { id: 'R1', quote: 'Păstrează adresa', expect: 'Adresa rămâne după reload' }
const b = { run: 'a', ui: true, base: null, scope: 'Doar formularul', requirements: [r] }
const o = { run: 'a', rows: [] }

test('UI include controalele chiar când lipsesc observațiile', () => {
  assert.deepEqual(checks(b, o).map(x => x.id),
    ['R1', 'SUITE', 'SCOPE', 'DESKTOP', 'MOBILE', 'CONSOLE'])
  assert.deepEqual(checks({ ...b, ui: false }, o).map(x => x.id),
    ['R1', 'SUITE', 'SCOPE'])
})

test('respinge cereri vide, ambigue structural sau duplicate', () => {
  for (const patch of [
    { requirements: [] }, { requirements: [r, r] }, { ui: 'false' },
    { requirements: [{ ...r, quote: ' ' }] }, { base: '' }
  ]) assert.throws(() => checks({ ...b, ...patch }, o))
})

test('respinge rulări amestecate și ID-uri neașteptate', () => {
  assert.throws(() => checks(b, { ...o, run: 'b' }))
  for (const rows of [[{ id: 'R2' }], [{ id: 'R1' }, { id: 'R1' }]]) {
    assert.throws(() => checks(b, { ...o, rows }))
  }
})

test('păstrează formularea cerințelor și a limitelor', () => {
  const second = { id: 'R2', quote: 'Salvează', expect: 'Datele sunt salvate' }
  const input = { ...b, base: 'abc', requirements: [r, second] }
  assert.deepEqual(checks(input, { ...o, rows: [{ id: 'MOBILE' }] }), [
    r, second,
    { id: 'SUITE', quote: '', expect: 'Testele relevante trec' },
    { id: 'SCOPE', quote: b.scope, expect: 'Schimbările respectă limitele cererii' },
    { id: 'DESKTOP', quote: '', expect: 'Flux utilizabil la 1440 × 900' },
    { id: 'MOBILE', quote: '', expect: 'Flux utilizabil la 390 × 844' },
    { id: 'CONSOLE', quote: '', expect: 'Fără erori noi de consolă în fluxul testat' }
  ])
})

test('explică erorile structurale inclusiv pentru intrări null', () => {
  for (const invalid of [null, undefined, [], 42, '']) {
    assert.throws(() => checks(invalid, o), /Structură/)
    assert.throws(() => checks(b, invalid), /Structură/)
    assert.throws(() => checks({ ...b, requirements: [invalid] }, o), /Cerință/)
    assert.throws(() => checks(b, { ...o, rows: [invalid] }), /Observație/)
  }
  for (const patch of [{ scope: ' ' }, { base: undefined }, { requirements: {} }]) {
    assert.throws(() => checks({ ...b, ...patch }, o), /Structură/)
  }
  assert.throws(() => checks(b, { ...o, rows: {} }), /Structură/)
})

test('respinge ID-uri rezervate, incorecte sau în afara verificărilor active', () => {
  for (const id of ['R0', 'R01', 'R-1', 'R1 ', 'SCOPE', ['R1']]) {
    assert.throws(() => checks({ ...b, requirements: [{ ...r, id }] }, o), /Cerință/)
  }
  assert.throws(() => checks({ ...b, ui: false }, { ...o, rows: [{ id: 'MOBILE' }] }), /Observație/)
})
