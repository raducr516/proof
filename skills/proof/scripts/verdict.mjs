import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checks, text } from './contract.mjs'

export function readTextFile(path) {
  if (!lstatSync(path).isFile()) throw Error('Fișier obișnuit necesar')
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  const fd = openSync(path, flags)
  try {
    if (!fstatSync(fd).isFile()) throw Error('Fișier obișnuit necesar')
    const bytes = readFileSync(fd)
    if (bytes.includes(0)) throw Error('Fișier binar')
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } finally {
    closeSync(fd)
  }
}

function artifact(dir, name) {
  if (!text(name) || !/^[a-zA-Z0-9_-]+[.](txt|log)$/.test(name)) return false
  try {
    return text(readTextFile(join(dir, name)))
  } catch {
    return false
  }
}

export function evaluate(b, o, dir) {
  const list = checks(b, o)
  const byId = new Map(o.rows.map(r => [r.id, r]))
  const rows = list.map(c => {
    const r = byId.get(c.id)
    const missing = actual => ({ ...c, status: 'INCOMPLETE', actual })
    if (!r) return missing('Verificare omisă')
    if (r.status === 'INCOMPLETE') return missing(text(r.actual) ? r.actual : 'Motiv absent')
    if (c.id === 'SCOPE' && b.base === null) return missing('Stare inițială necunoscută')
    if (!['PASS', 'FAIL'].includes(r.status) || !text(r.action) || !text(r.actual) ||
        !artifact(dir, r.file)) return missing('Observație sau dovadă invalidă')
    const result = { ...c, status: r.status, action: r.action, actual: r.actual, file: r.file }
    if (c.id === 'SUITE') {
      if (!Number.isInteger(r.exitCode) || r.exitCode < 0) return missing('Cod de ieșire invalid')
      result.exitCode = r.exitCode
      if (r.exitCode !== 0) result.status = 'FAIL'
    }
    return result
  })
  const status = rows.some(r => r.status === 'FAIL') ? 'FAIL'
    : rows.every(r => r.status === 'PASS') ? 'PASS' : 'INCOMPLETE'
  return { run: b.run, status, rows }
}
