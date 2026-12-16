export const text = x => typeof x === 'string' && x.trim().length > 0

export function checks(b, o) {
  if (!text(b?.run) || b.run !== o?.run || typeof b.ui !== 'boolean' ||
      !text(b.scope) || !(b.base === null || text(b.base)) ||
      !Array.isArray(b.requirements) || !b.requirements.length ||
      !Array.isArray(o.rows)) throw Error('Structură sau identificator de rulare invalid')
  const ids = new Set()
  const list = Array.from(b.requirements, requirement => {
    const { id, quote, expect } = requirement ?? {}
    if (!text(id) || !/^R[1-9][0-9]*$/.test(id) || ids.has(id) ||
        !text(quote) || !text(expect)) throw Error('Cerință invalidă sau duplicată')
    ids.add(id)
    return { id, quote, expect }
  })
  const add = (id, expect, quote = '') => {
    ids.add(id)
    list.push({ id, quote, expect })
  }
  add('SUITE', 'Testele relevante trec')
  add('SCOPE', 'Schimbările respectă limitele cererii', b.scope)
  if (b.ui) {
    add('DESKTOP', 'Flux utilizabil la 1440 × 900')
    add('MOBILE', 'Flux utilizabil la 390 × 844')
    add('CONSOLE', 'Fără erori noi de consolă în fluxul testat')
  }
  for (const row of o.rows) {
    if (!ids.delete(row?.id)) throw Error('Observație necunoscută sau duplicată')
  }
  return list
}
