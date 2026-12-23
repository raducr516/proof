import { join } from 'node:path'
import { checks, text } from './contract.mjs'
import { bytes, digest, readTextFile } from './files.mjs'
import { validImage } from './reports.mjs'

export const textName = /^[a-zA-Z0-9_-]+\.(txt|log)$/
const imageName = /^[a-zA-Z0-9_-]+\.(png|webp)$/
const invalid = actual => ({status:'INCOMPLETE', actual})
// A claimed PASS/FAIL whose evidence is malformed can be repaired before the
// run is sealed. The agent fixes the file from output it already captured.
const repairable = actual => ({...invalid(actual), repair:true})

export const squash = value => String(value ?? '').replace(/\s+/g,' ').trim()
// The shared probe log pasted once in observations.json. Proof writes it here.
export const LOG = 'proof-log.txt'

// Optional leading action:/actual: lines restate the row. Only the raw output
// after them can support the claimed actual. The shared log has no header.
// Each entry keeps its line number so a report can point at the excerpt.
function output(body, raw) {
  const lines = body.split('\n'), keys = new Set()
  let skip = 0
  while (!raw && /^(action|actual):/i.test(lines[skip] ?? '') && !keys.has(lines[skip].slice(0,6).toLowerCase()))
    keys.add(lines[skip++].slice(0,6).toLowerCase())
  return lines.map((line,i) => ({n:i+1, raw:line, text:squash(line)})).slice(skip).filter(l=>l.text)
}

function evidence(dir, file, raw = false) {
  if (!text(file)) return
  const path = join(dir,file)
  try {
    if (imageName.test(file) && validImage(dir,file)) return {sha256:digest(bytes(path))}
    if (!textName.test(file)) return
    const body = readTextFile(path)
    if (!text(body)) return
    const entries = output(body,raw), lines = entries.map(l=>l.text)
    return {sha256:digest(bytes(path)), body:squash(body), entries, lines, output:lines.join(' ')}
  } catch {
    return
  }
}

const excerpt = (e, {action, actual}) => !e.lines || (text(action) && text(actual) &&
  e.body.includes(squash(action)) && e.output.includes(squash(actual)))

function proof(dir, file, row) {
  const e = evidence(dir,file)
  if (e && (!row || excerpt(e,row))) return e.sha256
}

// Explains a rejection so the agent can repair the evidence without
// repeating every check. Only called after proof() has already refused it.
// Lists every problem it can see, so one repair round is enough.
function rejection(dir, {id, action, actual, file}, reused) {
  const problems = []
  if (!text(file)) problems.push(`Missing evidence file. Print a log line starting with ${id}, or give the row its own output or file.`)
  if (!text(action)) problems.push('Missing action or actual: add action, the command or steps run.')
  if (!text(actual) && text(file)) problems.push('Missing action or actual: add actual, the decisive line copied verbatim from the output.')
  if (!text(file)) return problems.join(' ')
  const done = last => [...problems,last].join(' ')
  if (!textName.test(file) && !imageName.test(file))
    return done(`Evidence file ${file}: name must use letters, digits, _ or - with .txt, .log, .png or .webp, directly inside the run directory`)
  if (reused) return done(reused)
  if (imageName.test(file)) return done(`Evidence file ${file} is missing or not a valid static image`)
  const e = evidence(dir,file)
  const source = file.startsWith('proof-') ? 'its output' : `the output in ${file} (header lines do not count)`
  if (!e) return done(file.startsWith('proof-') ? `${id}: output is empty or not UTF-8 text under 4 MiB`
    : `Evidence file ${file} is missing, empty or unreadable as UTF-8 text`)
  if (text(action) && !e.body.includes(squash(action)))
    problems.push(`Evidence file ${file} does not contain the exact action text. Start it with the line action: <action>.`)
  if (text(actual) && !e.output.includes(squash(actual)))
    problems.push(`${id}: actual does not occur in ${source}. Copy the decisive line from the output verbatim as actual and put interpretation in the report.`)
  return problems.length ? problems.join(' ') : 'Missing, reused or inconsistent evidence'
}

// Checks that may share a line with one requirement. Each tests input through
// the public interface, which a requirement's line can show. DESKTOP, MOBILE,
// CONSOLE, NETWORK and OVERFLOW sum up whole flows or one viewport, so a line
// about one requirement, or naming two viewports at once, cannot prove them.
// The exception is CONSOLE with a requirement about the console itself, such
// as "No errors in the browser console": that is the same observation.
const SHAREABLE = ['HTTP','EXIT','BOUNDARY']
const aboutConsole = check => /^R\d+$/.test(check.id) && /\b[ck]onsol(?!id)/i.test(check.quote+' '+check.expect)

// A line belongs to the checks it starts with: one ID as a whole token,
// "R1 ok" or "R1: ok" but never "R10 ok", or IDs joined by commas when one
// observation proves several, "R5, HTTP: 400". Grouped contexts such as
// "R1 desktop, mobile: ok" are values, since only check IDs count as labels.
function labels(raw, ids, consoleIds) {
  const line = raw.trim()
  const match = /^([A-Z][A-Z0-9]*)((?:\s*,\s*[A-Z][A-Z0-9]*)*)(?=[:\s]|$)/.exec(line)
  if (!match || !ids.includes(match[1])) return {ids:[]}
  const tokens = [match[1],...match[2].split(',').slice(1).map(t=>t.trim())]
  const value = line.slice(match[0].length).replace(/^:/,'').trim()
  if (tokens.length === 1) return {ids:tokens, value}
  const own = [...new Set(tokens.filter(t=>ids.includes(t)))]
  const name = tokens.join(', ')
  const alone = own.filter(t => !/^R\d+$/.test(t) && !SHAREABLE.includes(t) && !(t === 'CONSOLE' && own.some(o=>consoleIds.includes(o))))
  const problem = own.length < tokens.length ? `the line labelled ${name} names ${tokens.filter(t=>!ids.includes(t)||tokens.indexOf(t)!==tokens.lastIndexOf(t)).join(', ')}, which is not a check of this run or is repeated`
    : own.filter(t=>/^R\d+$/.test(t)).length > 1 ? `the line labelled ${name} carries more than one requirement. Print each requirement on its own line.`
    : alone.length ? `the line labelled ${name} shares ${alone.join(', ')}, which needs its own line. Only HTTP, EXIT or BOUNDARY may share a line, with one requirement.`
    : undefined
  return {ids:own, value, ...(problem && {problem})}
}

// Finds the excerpt of the shared log a row rests on: the line labelled with
// its ID, or for a given actual, the first labelled line containing it. An
// unlabelled row may cite any line not labelled for another check.
function locate(log, {id, actual}, ids, cases) {
  const own = log.entries.filter(l => l.ids.includes(id))
  const shared = line => line.problem ? {problem:`${id}: ${line.problem}`}
    : {lines:[line.n,line.n], value:line.value, with:line.ids.filter(other=>other!==id)}
  if (!text(actual)) {
    const distinct = new Set(own.map(l=>l.text)).size
    // One line per case is as good as one line for all, if they are together.
    const last = own.at(-1), between = log.entries.filter(l => l.n >= own[0]?.n && l.n <= last.n)
    if (distinct > 1 && cases && distinct === own.length && between.length === own.length && !own.some(l => l.problem || l.ids.length > 1 || !text(l.value))) {
      const value = own.map(l=>l.value).join(' | ')
      return {actual:value, value, lines:[own[0].n,last.n]}
    }
    if (distinct > 1) return {problem:`${id}: the log has ${distinct} different lines labelled ${id}. Print one line per check, or copy actual verbatim.`}
    const [line] = own
    if (!line) return {problem:`${id}: no log line starts with ${id} and the row has no actual. Print one line per check starting with its ID, or copy actual verbatim from the log.`}
    return !text(line.value) ? {problem:`${id}: the log line labelled ${id} has no result after the ID`}
      : {actual:line.value, ...shared(line)}
  }
  const want = squash(actual)
  if (own.length) {
    const line = own.find(l => l.text.includes(want))
    return line ? {actual, ...shared(line)}
      : {problem:`${id}: actual does not occur in its line of the log. Omit actual to use the line labelled ${id}, or copy the decisive part verbatim.`}
  }
  const others = new Set(log.entries.filter(l => l.ids.some(other => other !== id)).map(l=>l.n))
  const starts = []
  let offset = 0
  for (const l of log.entries) starts.push(offset), offset += l.text.length + 1
  const at = position => log.entries[starts.findLastIndex(start => start <= position)].n
  let found = false
  for (let i = log.output.indexOf(want); i >= 0; i = log.output.indexOf(want,i + 1)) {
    found = true
    const lines = [at(i), at(i + want.length - 1)]
    if (!log.entries.some(l => l.n >= lines[0] && l.n <= lines[1] && others.has(l.n)))
      return {actual, lines, value:log.entries.filter(l => l.n >= lines[0] && l.n <= lines[1]).map(l=>l.text).join(' | ')}
  }
  return {problem: found ? `${id}: actual occurs only in lines labelled for other checks. Print a line that starts with ${id}, or label that line with both IDs, such as "R5, HTTP: ...", when it proves both.`
    : `${id}: actual does not occur in the log. Copy the decisive line verbatim as actual, or omit actual and print a line that starts with ${id}.`}
}

// Cases of a requirement without a value in its evidence. A line gives them as
// "R1 text: exit 3 | --json: exit 3", or "R1 text, --json: exit 3" when they
// agree. "--to, --json" is a case in a variant and needs both names in one
// label. Agents write json for --json and from-only for "from only", so
// punctuation and case are ignored unless that would merge two cases, and
// 1280 × 800 is the same size as 1280x800. A value
// printed under another label can be quoted in the row's own cases.
function unseen(names, value, quoted) {
  const parts = value.split(/[|;]/).map(part => /^(.*):\s*\S/.exec(part)?.[1] ?? '')
  const plain = x => x.toLowerCase().replace(/(\d)\s*[x×]\s*(?=\d)/g,'$1x').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
  const single = [...new Set(names.flatMap(name => name.split(', ')))], words = single.map(plain)
  const loose = words.every(Boolean) && new Set(words).size === words.length
  const has = (text, name) => new RegExp('(?<![\\p{L}\\p{N}_-])'+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\p{L}\\p{N}_-])','u').test(text)
  const quotes = names.map(name => squash(quoted?.[name]))
  return names.filter((name,i) => {
    if (quotes[i]) return !squash(value).includes(quotes[i]) || quotes.indexOf(quotes[i]) !== quotes.lastIndexOf(quotes[i])
    return !parts.some(part => name.split(', ').every(x => has(part.toLowerCase(),squash(x).toLowerCase()) || (loose && has(plain(part),plain(x)))))
  })
}

// An omitted row keeps the run open. The agent adds it from output already
// captured, or as INCOMPLETE with the reason, which always seals.
function observed(dir, row, check, reused, place) {
  if (!row && check.ambiguous) return invalid('Unresolved criterion: '+check.expect)
  if (!row) return repairable(check.id === 'SUITE'
    ? 'No suite captured. Run the suite with exec, or explain in suiteBlocker why it cannot run.'
    : `${check.id}: no row. Add it from output already captured, or mark it INCOMPLETE with the reason as actual.`)
  const {status,action,file,screenshot} = row
  const actual = place?.actual ?? row.actual
  const partial = { ...(text(action) && {action}) }
  const hash = place ? place.sha256 : proof(dir,file,status === 'INCOMPLETE' ? null : row)
  if (hash) Object.assign(partial, place ? {file:LOG,sha256:hash,lines:place.lines} : {file,sha256:hash})
  // Every problem of a claimed PASS or FAIL is listed at once. A quiet place
  // means its evidence is already named for repair elsewhere, such as a broken
  // log, so only the row's own problems are added.
  const problems = []
  if (screenshot !== undefined) {
    const imageHash = text(screenshot) && imageName.test(screenshot) && proof(dir,screenshot)
    if (!imageHash && status === 'INCOMPLETE') return invalid('Invalid screenshot')
    if (!imageHash) problems.push(`Screenshot ${screenshot} is missing or not a valid static PNG/WebP with a simple name.`)
    else Object.assign(partial,{screenshot,screenshotSha256:imageHash})
  }
  if (status === 'INCOMPLETE') return {...partial,...invalid(text(actual) ? actual : 'Missing blocker')}
  if (check.ambiguous) return invalid('Unresolved criterion: '+check.expect)
  if (!['PASS','FAIL'].includes(status)) problems.push('Status must be PASS, FAIL or INCOMPLETE.')
  if (place && !text(action))
    problems.push('Missing action or actual: add action to the row, or one top-level action for all rows resting on the log.')
  if (place?.problem) problems.push(place.problem)
  else if (!place && (!text(action) || !text(actual) || !hash || reused)) problems.push(rejection(dir,row,reused))
  if (check.cases && status === 'PASS' && !problems.length && !place?.quiet) {
    const missing = unseen(check.cases,place ? place.value : evidence(dir,file)?.lines?.join(' | ') ?? actual,row.cases)
    if (missing.length) problems.push(`${check.id}: no observed value for ${missing.join(', ')}. Print each case with its value, as "${check.id} ${check.cases[0]}: <value> | ...". If the evidence has the value under another label, list the row with "cases": {"${missing[0]}": "<that part copied verbatim>"}. A case you did not test makes the check INCOMPLETE.`)
  }
  if (problems.length) return repairable(problems.join(' '))
  if (place?.quiet) return {...repairable('Evidence named for repair above'), quiet:true}
  return {...partial,status,actual}
}

// The exit and HTTP controls ask for the status of valid and invalid input.
// Requirement lines usually print both, so a run without a separate row takes
// them from there. DESKTOP and MOBILE likewise, when every requirement line
// that names one viewport names both. In a desktop app the window sizes take
// the place of the two viewports. CONSOLE is never implied.
const STATUS = {
  EXIT:[/\b(?:exit(?:s|ed)?(?:[ _-]?(?:code|status))?|status|code)\b\W{0,3}(\d{1,3})\b/gi, n => n === 0, n => n > 0, 'exit '],
  HTTP:[/(?:^|[:>→|,;(]\s*|\b(?:http|status|code)\W{0,3})([1-5]\d\d)\b(?!\s*items)/gi, n => n >= 200 && n < 300, n => n >= 400 && n < 500, 'HTTP ']
}
function implied({id, cases}, rows, value) {
  const required = rows.filter(r => /^R\d+$/.test(r.id))
  if (STATUS[id]) {
    const [pattern,valid,refused,label] = STATUS[id]
    const codes = r => [...value(r).matchAll(pattern)].map(([,n]) => Number(n))
    const failed = required.filter(r => r.status === 'FAIL' && codes(r).length)
    if (failed.length) return invalid(`Not judged separately, because ${failed.map(r=>r.id).join(', ')} failed. The status is shown there.`)
    const passed = required.filter(r => r.status === 'PASS')
    const shown = [valid,refused].map(wanted => {
      for (const r of passed) for (const n of codes(r)) if (wanted(n)) return {id:r.id,n}
    })
    if (shown.every(Boolean) && !(id === 'HTTP' && passed.some(r => codes(r).some(n => n >= 500))))
      return {status:'PASS', action:'Taken from requirement lines', actual:shown.map(s => `${s.id}: ${label}${s.n}`).join(' | ')}
  }
  if (id === 'DESKTOP' && cases) {
    const missing = r => unseen(cases,value(r)).length
    const sized = required.filter(r => missing(r) < cases.length)
    if (sized.length && sized.every(r => r.status === 'PASS' && !missing(r)))
      return {status:'PASS', action:'Taken from requirement lines', actual:cases.join(', ')+' shown by '+sized.map(r=>r.id).join(', ')}
  } else if (['DESKTOP','MOBILE'].includes(id)) {
    const both = required.filter(r => /\b(?:desktop|mobile)\b/i.test(value(r)))
    if (both.length && both.every(r => r.status === 'PASS' && /\bdesktop\b/i.test(value(r)) && /\bmobile\b/i.test(value(r))))
      return {status:'PASS', action:'Taken from requirement lines', actual:'Both viewports shown by '+both.map(r=>r.id).join(', ')}
  }
}

export function evaluate(b, o, dir, controls = []) {
  const list = checks(b,o)
  // Primary evidence must be unique. A repeated attachment is decorative
  // when independent logs already establish each outcome.
  // An earlier suite attempt is generated evidence like the suite itself.
  const generated = controls.flatMap(r => r.earlier ? [r,r.earlier] : [r])
  const primary = new Map(generated.map(r=>[r.sha256,r.file]))
  const reused = new Map()
  const share = name => reused.set(name,`Evidence file ${name} is attached to more than one check or repeats another file`)
  share('suite.log'); share('suite-retry.log'); share('scope.log')
  const attachments = new Set()
  for (const {file} of o.rows) {
    // Inline files are compared by output below, so only the later copy is named.
    const hash = !file?.startsWith?.('proof-') && proof(dir,file)
    if (!hash) continue
    if (primary.has(hash)) [primary.get(hash),file].forEach(share)
    primary.set(hash,file)
  }
  for (const {screenshot} of o.rows) {
    const hash = proof(dir,screenshot)
    if (primary.has(hash)) share(primary.get(hash))
  }
  // The same output must not back two claims, even under a different header,
  // and generated logs cannot back a manual claim. A log starts with its action
  // and actual lines. Blocked rows may share one blocker, and a single line
  // that also occurs in a log stays allowed.
  const logs = generated.map(r=>evidence(dir,r.file)).filter(e=>e?.lines)
  const copied = e => logs.some(log => (e.lines.length > 1 && log.output.includes(e.output)) ||
    (log.lines.length > 3 && e.output.includes(log.lines.slice(2).join(' '))))
  const shared = text(o.log) ? evidence(dir,o.log,true) : undefined
  // With log and logFile together, a row may not repeat either part alone.
  const parts = (o.parts ?? []).map(part => output(part,true).map(l=>l.text).join(' '))
  const seen = new Map()
  for (const row of o.rows) {
    const e = evidence(dir,row.file)
    if (!e?.lines?.length || reused.has(row.file)) continue
    if (['PASS','FAIL'].includes(row.status)) {
      if (seen.has(e.output))
        reused.set(row.file,`${row.id}: the same output is attached to ${seen.get(e.output)}. Give each check its own output.`)
      else if (e.output === shared?.output || parts.includes(e.output))
        reused.set(row.file,`${row.id}: output repeats the shared log. Omit output and file so the row rests on its line of the log.`)
      else if (copied(e))
        reused.set(row.file,`${row.id}: output repeats the captured suite or scope log. A manual check needs output from its own direct probe.`)
    }
    if (!seen.has(e.output)) seen.set(e.output,row.id)
  }
  // Rows without their own output or file rest on the shared log. Each
  // passing or failing row needs its own excerpt, and none may come from the
  // suite. A blocked row needs no excerpt but may take its blocker from a line.
  // Two rows share a line only when the line itself names both and they
  // claim the same status, since it is one observation.
  const places = new Map()
  if (shared?.entries) {
    const ids = list.map(c=>c.id), taken = [], repeated = copied(shared)
    for (const l of shared.entries) Object.assign(l,labels(l.raw,ids,list.filter(aboutConsole).map(c=>c.id)))
    const conflict = ({id, status}, {lines, with: also = []}) => {
      if (repeated) return `${id}: the shared log repeats the captured suite or scope log. A manual check needs output from its own direct probe.`
      const other = taken.find(t => t.lines[0] <= lines[1] && lines[0] <= t.lines[1] &&
        !(also.includes(t.id) && t.lines[0] === lines[0] && t.lines[1] === lines[1] && t.status === status))
      if (other?.status !== status && also.includes(other?.id))
        return `${id}: shares its line with ${other.id} but claims ${status} against ${other.status}. One observation gives both the same status, or print each on its own line.`
      if (other) return `${id}: rests on the same log line as ${other.id}. Give each check its own line, or label one line with both when it proves both, such as "R5, HTTP: ...".`
      const excerpt = shared.entries.filter(l => l.n >= lines[0] && l.n <= lines[1])
      const output = excerpt.map(l=>l.text).join(' ')
      if (seen.has(output)) return `${id}: its log line repeats the output attached to ${seen.get(output)}. Give each check its own output.`
      if (excerpt.length > 1 && copied({lines:excerpt,output}))
        return `${id}: excerpt repeats the captured suite or scope log. A manual check needs output from its own direct probe.`
    }
    for (const row of o.rows) {
      if (row.file !== undefined) continue
      const place = locate(shared,row,ids,list.find(c=>c.id===row.id)?.cases)
      const problem = row.status !== 'INCOMPLETE' && (place.problem && !repeated ? place.problem : conflict(row,place))
      if (problem) places.set(row.id,{problem})
      else if (!place.problem) {
        if (['PASS','FAIL'].includes(row.status)) taken.push({id:row.id,status:row.status,lines:place.lines})
        places.set(row.id,{...place,sha256:shared.sha256})
      }
    }
  }
  for (const id of o.quiet ?? []) places.set(id,{quiet:true})
  const rows = list.map(check => {
    const auto = controls.find(r=>r.id===check.id)
    if (auto) {
      for (const r of [auto,auto.earlier].filter(Boolean))
        if (!r.sha256 || proof(dir,r.file)!==r.sha256) throw Error('Invalid or changed '+check.id+' evidence')
      const {retry,...result} = auto
      return {...check,...result}
    }
    if (check.id==='SUITE' && text(o.suiteBlocker)) return {...check,...invalid(o.suiteBlocker)}
    const row = o.rows.find(r=>r.id===check.id)
    const result = observed(dir,row,check,reused.get(row?.file),places.get(row?.id))
    if (result.screenshotSha256) {
      if (attachments.has(result.screenshotSha256)) {
        delete result.screenshot
        delete result.screenshotSha256
      } else attachments.add(result.screenshotSha256)
    }
    return {...check,...result}
  })
  const value = r => places.get(r.id)?.value ?? r.actual ?? ''
  const labelled = id => shared?.entries?.some(l => l.ids?.includes(id))
  for (const [i,row] of rows.entries()) {
    if (!row.repair || o.rows.some(r => r.id === row.id) || labelled(row.id)) continue
    const {repair, actual, status, ...check} = row, found = implied(row,rows,value)
    // A requirement still being repaired may yet show it.
    if (found) rows[i] = {...check,...found}
    else if (rows.some(r => /^R\d+$/.test(r.id) && r.repair)) row.quiet = row.id in STATUS
  }
  const status = rows.some(r => r.status === 'FAIL') ? 'FAIL'
    : rows.every(r => r.status === 'PASS') ? 'PASS' : 'INCOMPLETE'
  return { run:b.run, status, rows }
}

export function verifyArtifacts(report, dir) {
  for (const row of report.rows) {
    if ((row.file && proof(dir,row.file)!==row.sha256) ||
        (row.earlier && proof(dir,row.earlier.file)!==row.earlier.sha256) ||
        (row.screenshot && proof(dir,row.screenshot)!==row.screenshotSha256))
      throw Error('Evidence changed for '+row.id)
  }
}
