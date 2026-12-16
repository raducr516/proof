import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('formularul include un buton de salvare', () => {
  const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8')
  assert.match(html, /<button>Salvează<\/button>/)
})
