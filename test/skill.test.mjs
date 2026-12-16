import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { checks } from '../skills/proof/scripts/contract.mjs'

const read = file => readFileSync(new URL('../skills/proof/' + file, import.meta.url), 'utf8')

test('pachetul descrie activarea, probele și modul fără modificări', () => {
  const skill = read('SKILL.md')
  assert.match(skill, /^---\nname: proof\ndescription: [^\n]+\ndisable-model-invocation: true\n---/)
  const policy = read('agents/openai.yaml')
  assert.equal(policy.trim(), 'policy:\n  allow_implicit_invocation: false')
  for (const token of ['brief.json', 'observations.json', 'scripts/proof.mjs',
    'INCOMPLETE', '390 × 844', '1440 × 900', 'Nu modifica']) {
    assert.ok(skill.includes(token), token)
  }
})

test('exemplele din skill respectă contractul pentru un proiect fără UI', () => {
  const skill = read('SKILL.md')
  const [brief, observations] = Array.from(skill.matchAll(/^```json\n([\s\S]*?)^```/gm),
    match => JSON.parse(match[1]))
  assert.deepEqual(checks(brief, observations).map(check => check.id), ['R1', 'SUITE', 'SCOPE'])
  assert.deepEqual(observations.rows.map(row => row.id), ['R1', 'SUITE', 'SCOPE'])
})
