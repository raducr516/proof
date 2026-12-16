import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

export const digest = value => createHash('sha256').update(value).digest('hex')

export function bytes(path, limit = 8 * 1024 * 1024) {
  if (!lstatSync(path).isFile()) throw Error('Regular file required')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) throw Error('Unsafe or oversized file')
    return readFileSync(fd)
  } finally {
    closeSync(fd)
  }
}

export function readTextFile(path) {
  const data = bytes(path, 4 * 1024 * 1024)
  if (data.includes(0)) throw Error('Binary input')
  return new TextDecoder('utf-8', { fatal:true }).decode(data)
}

export function read(dir, name) {
  try {
    return JSON.parse(readTextFile(join(dir,name)))
  } catch {
    throw Error('Missing, unsafe or invalid JSON in ' + name)
  }
}

export function create(dir, name, data) {
  const content = typeof data === 'string' ? data : JSON.stringify(data,null,2) + '\n'
  writeFileSync(join(dir,name), content, {flag:'wx', mode:0o600})
  return digest(content)
}
