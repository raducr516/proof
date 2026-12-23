export const text = x => typeof x === 'string' && x.trim().length > 0
const pathRule = x => text(x) && !/[\\*?\x00]/.test(x) &&
  x.split('/').every(part => part && part !== '.' && part !== '..')

// Named situations a requirement must hold in, such as output formats, write
// operations or option combinations. Each needs its own observed value.
const caseList = x => Array.isArray(x) && x.length > 0 && new Set(x).size === x.length &&
  x.every(name => text(name) && name.length <= 60 && !/[|:;,\r\n]/.test(name))

// Variants are ways to get the same result, such as text and --json. A rule
// that works in one is often broken in the other, so every requirement needs
// each of its cases in each variant unless it says variants:false.
function combine(cases = [], variants = []) {
  if (variants.length < 2) return cases
  // A variant repeated among the cases adds nothing.
  const own = cases.filter(name => !variants.includes(name))
  return own.length ? own.flatMap(name => variants.map(variant => name+', '+variant)) : variants
}

// Window sizes a desktop app must work at, in logical pixels: "1280x800".
const windowList = x => caseList(x) && x.every(size => /^[1-9]\d{2,4}x[1-9]\d{2,4}$/.test(size))

// The line a probe should print for each manual check, ready to fill in.
// Requirement lines carry the exit or HTTP status, so EXIT and HTTP need none.
export function probeLines(list) {
  const status = list.some(c => c.id === 'EXIT') ? ', exit N' : list.some(c => c.id === 'HTTP') ? ', HTTP N' : ''
  return list.filter(c => !['SUITE','SCOPE','EXIT','HTTP'].includes(c.id) && !c.ambiguous)
    .map(c => c.id+' '+(c.cases ?? ['']).map(name => (name && name+': ')+'<value'+(/^R\d/.test(c.id) ? status : '')+'>').join(' | '))
}

export function checks(b, o) {
  if (!text(b?.run) || b.run !== o?.run || typeof b.ui !== 'boolean' ||
      !text(b.scope) || !(b.base === null || text(b.base)) ||
      !Array.isArray(b.requirements) || !b.requirements.length ||
      !Array.isArray(o.rows)) throw Error('Invalid structure or mismatched run')
  if (b.profile !== undefined && !['web','desktop','api','cli','lib'].includes(b.profile))
    throw Error('Invalid profile')
  if (b.ui && b.profile && !['web','desktop'].includes(b.profile)) throw Error('UI requires the web or desktop profile')
  // Leaving MOBILE out is a claim about the app, so the report says where the
  // window sizes come from.
  if (b.profile === 'desktop') {
    if (!windowList(b.windows))
      throw Error('windows must list the distinct window sizes the app has to work at, such as ["1280x800", "1024x700"]')
    if (!text(b.windowSource))
      throw Error('windowSource missing. Say where the window sizes come from: the task, the user\'s answer or a file such as src-tauri/tauri.conf.json.')
  } else if ('windows' in b || 'windowSource' in b) throw Error('windows and windowSource require the desktop profile')
  for (const key of ['allowedPaths','forbiddenPaths']) {
    if (key in b && (!Array.isArray(b[key]) || !b[key].length || !b[key].every(pathRule)))
      throw Error('Invalid path rules: '+key)
  }
  for (const key of ['stabilityOnly','noPathLimits'])
    if (key in b && typeof b[key] !== 'boolean') throw Error('Invalid flag: '+key)
  if ('preexisting' in b && (!b.preexisting || typeof b.preexisting !== 'object' ||
      Array.isArray(b.preexisting) || !Object.entries(b.preexisting).every(([name,h]) =>
        pathRule(name) && text(h) && /^[a-f0-9]{64}$/.test(h)))) throw Error('Invalid prior file list')
  if ('suiteTimeout' in b && !(Number.isInteger(b.suiteTimeout) && b.suiteTimeout > 0 && b.suiteTimeout <= 1800))
    throw Error('suiteTimeout must be a whole number of seconds from 1 to 1800')
  if (b.profile === 'cli' && !('variants' in b))
    throw Error('variants missing. List the output formats or modes that give the same result, such as ["text", "--json"], or [] when there is only one.')
  if ('variants' in b && !(Array.isArray(b.variants) && (!b.variants.length || caseList(b.variants))))
    throw Error('variants must be a list of distinct short names without | : ; or ,')
  const ids = new Set()
  const list = Array.from(b.requirements, requirement => {
    const { id, quote, expect, ambiguous, cases, variants } = requirement ?? {}
    if (!text(id) || !/^R[1-9][0-9]*$/.test(id) || ids.has(id) ||
        !text(quote) || !text(expect) || (ambiguous !== undefined && typeof ambiguous !== 'boolean'))
      throw Error('Requirement invalid or duplicated')
    if (cases !== undefined && !caseList(cases))
      throw Error(id+': cases must be a list of distinct short names without | : ; or ,')
    if (variants !== undefined && variants !== false) throw Error(id+': variants can only be false, when they cannot matter for this requirement')
    const all = combine(cases,variants === false ? [] : b.variants)
    ids.add(id)
    return { id, quote, expect, ...(all.length > 1 && {cases:all}), ...(ambiguous && {ambiguous}) }
  })
  // Path limits are stated up front, so a missing rule is caught at init
  // rather than as an INCOMPLETE scope at the end.
  if (b.noPathLimits && (b.allowedPaths || b.forbiddenPaths))
    throw Error('noPathLimits cannot be combined with allowedPaths or forbiddenPaths')
  if (!b.allowedPaths && !b.forbiddenPaths && !b.noPathLimits && !b.stabilityOnly)
    throw Error('Path limits missing. Add allowedPaths or forbiddenPaths from the task, or "noPathLimits": true only when the task sets no limit on which files may change.')
  const add = (id, expect, quote = '', cases) => {
    ids.add(id)
    list.push({ id, quote, expect, ...(cases && {cases}) })
  }
  add('SUITE', 'Relevant tests pass')
  add('SCOPE', 'Changes stay within the requested scope', b.scope)
  if (b.profile === 'desktop') {
    add('DESKTOP', 'Usable flow in the app window at '+b.windows.map(size => size.replace('x',' × ')).join(', '),
      'Window sizes from: '+b.windowSource, [...b.windows])
    add('CONSOLE', 'No new errors in the app console or log in the tested flow')
  } else if (b.ui || b.profile === 'web') {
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
  // Every bad row is named at once. The error carries the usable rows, so
  // the rest can still be checked in the same repair round.
  const listed = new Set(), problems = []
  const rows = o.rows.filter(row => {
    const id = row?.id
    if (['SUITE','SCOPE'].includes(id)) problems.push('SUITE and SCOPE are generated by Proof. Remove manual controls.')
    else if (!ids.has(id)) problems.push(`Observation unknown: ${JSON.stringify(id ?? null)} is not a check of this run.`)
    else if (listed.has(id)) problems.push(`Observation duplicated: ${id} appears more than once in rows or pass. Keep one.`)
    else return listed.add(id)
  })
  if (problems.length) throw Object.assign(Error([...new Set(problems)].join(' ')),{rows})
  return list
}
