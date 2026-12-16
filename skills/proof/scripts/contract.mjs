export const text = x => typeof x === 'string' && x.trim().length > 0
const pathRule = x => text(x) && !/[\\*?\x00]/.test(x) &&
  x.split('/').every(part => part && part !== '.' && part !== '..')

export function checks(b, o) {
  if (!text(b?.run) || b.run !== o?.run || typeof b.ui !== 'boolean' ||
      !text(b.scope) || !(b.base === null || text(b.base)) ||
      !Array.isArray(b.requirements) || !b.requirements.length ||
      !Array.isArray(o.rows)) throw Error('Invalid structure or mismatched run')
  if (b.profile !== undefined && !['web','api','cli','lib'].includes(b.profile))
    throw Error('Invalid profile')
  if (b.ui && b.profile && b.profile !== 'web') throw Error('UI requires the web profile')
  for (const key of ['allowedPaths','forbiddenPaths']) {
    if (key in b && (!Array.isArray(b[key]) || !b[key].length || !b[key].every(pathRule)))
      throw Error('Invalid path rules: '+key)
  }
  if ('stabilityOnly' in b && typeof b.stabilityOnly !== 'boolean') throw Error('Invalid stability flag')
  if ('preexisting' in b && (!b.preexisting || typeof b.preexisting !== 'object' ||
      Array.isArray(b.preexisting) || !Object.entries(b.preexisting).every(([name,h]) =>
        pathRule(name) && text(h) && /^[a-f0-9]{64}$/.test(h)))) throw Error('Invalid prior file list')
  const ids = new Set()
  const list = Array.from(b.requirements, requirement => {
    const { id, quote, expect, ambiguous } = requirement ?? {}
    if (!text(id) || !/^R[1-9][0-9]*$/.test(id) || ids.has(id) ||
        !text(quote) || !text(expect) || (ambiguous !== undefined && typeof ambiguous !== 'boolean'))
      throw Error('Requirement invalid or duplicated')
    ids.add(id)
    return { id, quote, expect, ...(ambiguous && {ambiguous}) }
  })
  const add = (id, expect, quote = '') => {
    ids.add(id)
    list.push({ id, quote, expect })
  }
  add('SUITE', 'Relevant tests pass')
  add('SCOPE', 'Changes stay within the requested scope', b.scope)
  if (b.ui || b.profile === 'web') {
    add('DESKTOP', 'Usable flow at 1440 × 900')
    add('MOBILE', 'Usable flow at 390 × 844')
    add('CONSOLE', 'No new console errors in the tested flow')
    if (b.level === 'deep') {
      add('NETWORK','No unexpected new HTTP failures')
      add('OVERFLOW','No unintended horizontal scrolling on mobile')
    }
  }
  if (b.profile === 'api') add('HTTP','Check response status, body and invalid input')
  if (b.profile === 'cli') add('EXIT','Check output and exit codes for valid and invalid input')
  if (b.profile === 'lib') add('BOUNDARY','Check a boundary case through the public API')
  for (const row of o.rows) {
    if (!ids.delete(row?.id)) throw Error('Observation unknown or duplicated')
  }
  return list
}
