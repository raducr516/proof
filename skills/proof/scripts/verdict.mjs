import { join } from 'node:path'
import { checks, text } from './contract.mjs'
import { bytes, digest, readTextFile } from './files.mjs'
import { validImage } from './reports.mjs'

const textName = /^[a-zA-Z0-9_-]+\.(txt|log)$/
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
function rejection(dir, {id, action, actual, file}, reused) {
  if (!text(file)) return 'Missing evidence file. Give the row its own output or file, or a labelled line in log.'
  if (!text(action) || !text(actual)) return 'Missing action or actual'
  if (!textName.test(file) && !imageName.test(file))
    return `Evidence file ${file}: name must use letters, digits, _ or - with .txt, .log, .png or .webp, directly inside the run directory`
  if (reused) return reused
  if (imageName.test(file)) return `Evidence file ${file} is missing or not a valid static image`
  const e = evidence(dir,file)
  const source = file.startsWith('proof-') ? 'its output' : `the output in ${file} (header lines do not count)`
  if (!e) return file.startsWith('proof-') ? `${id}: output is empty or not UTF-8 text under 4 MiB`
    : `Evidence file ${file} is missing, empty or unreadable as UTF-8 text`
  if (!e.body.includes(squash(action))) return `Evidence file ${file} does not contain the exact action text`
  if (!e.output.includes(squash(actual)))
    return `${id}: actual does not occur in ${source}. Copy the decisive line from the output verbatim as actual and put interpretation in the report.`
  return 'Missing, reused or inconsistent evidence'
}

// A line belongs to a check when it starts with the check's ID as a whole
// token, optionally followed by a colon: "R1 ok" and "R1: ok", never "R10 ok".
const label = (line, id) => line.startsWith(id) && /^(:|\s|$)/.test(line.slice(id.length))

// Finds the excerpt of the shared log a row rests on: the line labelled with
// its ID, or for a given actual, the first labelled line containing it. An
// unlabelled row may cite any line not labelled for another check.
function locate(log, {id, actual}, ids) {
  const own = log.entries.filter(l => label(l.text,id))
  if (!text(actual)) {
    const distinct = new Set(own.map(l=>l.text)).size
    if (distinct > 1) return {problem:`${id}: the log has ${distinct} different lines labelled ${id}. Print one line per check, or copy actual verbatim.`}
    const [line] = own
    if (!line) return {problem:`${id}: no log line starts with ${id} and the row has no actual. Print one line per check starting with its ID, or copy actual verbatim from the log.`}
    const value = line.raw.trim().slice(id.length).replace(/^:/,'').trim()
    return text(value) ? {actual:value, lines:[line.n,line.n]}
      : {problem:`${id}: the log line labelled ${id} has no result after the ID`}
  }
  const want = squash(actual)
  if (own.length) {
    const line = own.find(l => l.text.includes(want))
    return line ? {actual, lines:[line.n,line.n]}
      : {problem:`${id}: actual does not occur in its line of the log. Omit actual to use the line labelled ${id}, or copy the decisive part verbatim.`}
  }
  const others = new Set(log.entries.filter(l => ids.some(other => other !== id && label(l.text,other))).map(l=>l.n))
  const starts = []
  let offset = 0
  for (const l of log.entries) starts.push(offset), offset += l.text.length + 1
  const at = position => log.entries[starts.findLastIndex(start => start <= position)].n
  let found = false
  for (let i = log.output.indexOf(want); i >= 0; i = log.output.indexOf(want,i + 1)) {
    found = true
    const lines = [at(i), at(i + want.length - 1)]
    if (!log.entries.some(l => l.n >= lines[0] && l.n <= lines[1] && others.has(l.n))) return {actual, lines}
  }
  return {problem: found ? `${id}: actual occurs only in lines labelled for other checks. Print a line that starts with ${id}.`
    : `${id}: actual does not occur in the log. Copy the decisive line verbatim as actual, or omit actual and print a line that starts with ${id}.`}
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
  if (screenshot !== undefined) {
    const imageHash = text(screenshot) && imageName.test(screenshot) && proof(dir,screenshot)
    if (!imageHash) return status === 'INCOMPLETE' ? invalid('Invalid screenshot')
      : repairable(`Screenshot ${screenshot} is missing or not a valid static PNG/WebP with a simple name`)
    Object.assign(partial,{screenshot,screenshotSha256:imageHash})
  }
  if (status === 'INCOMPLETE') return {...partial,...invalid(text(actual) ? actual : 'Missing blocker')}
  if (check.ambiguous) return invalid('Unresolved criterion: '+check.expect)
  if (!['PASS','FAIL'].includes(status)) return repairable('Status must be PASS, FAIL or INCOMPLETE')
  if (place?.problem) return repairable(place.problem)
  if (!text(action) || !text(actual) || !hash || reused)
    return repairable(place ? 'Missing action or actual' : rejection(dir,row,reused))
  return {...partial,status,actual}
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
  const seen = new Map()
  for (const row of o.rows) {
    const e = evidence(dir,row.file)
    if (!e?.lines?.length || reused.has(row.file)) continue
    if (['PASS','FAIL'].includes(row.status)) {
      if (seen.has(e.output))
        reused.set(row.file,`${row.id}: the same output is attached to ${seen.get(e.output)}. Give each check its own output.`)
      else if (e.output === shared?.output)
        reused.set(row.file,`${row.id}: output repeats the shared log. Omit output and file so the row rests on its line of the log.`)
      else if (copied(e))
        reused.set(row.file,`${row.id}: output repeats the captured suite or scope log. A manual check needs output from its own direct probe.`)
    }
    if (!seen.has(e.output)) seen.set(e.output,row.id)
  }
  // Rows without their own output or file rest on the shared log. Each
  // passing or failing row needs its own excerpt, and none may come from the
  // suite. A blocked row needs no excerpt but may take its blocker from a line.
  const places = new Map()
  if (shared?.entries) {
    const ids = list.map(c=>c.id), taken = [], repeated = copied(shared)
    const conflict = (id, lines) => {
      if (repeated) return `${id}: the shared log repeats the captured suite or scope log. A manual check needs output from its own direct probe.`
      const other = taken.find(t => t.lines[0] <= lines[1] && lines[0] <= t.lines[1])
      if (other) return `${id}: rests on the same log line as ${other.id}. Give each check its own line.`
      const excerpt = shared.entries.filter(l => l.n >= lines[0] && l.n <= lines[1])
      const output = excerpt.map(l=>l.text).join(' ')
      if (seen.has(output)) return `${id}: its log line repeats the output attached to ${seen.get(output)}. Give each check its own output.`
      if (excerpt.length > 1 && copied({lines:excerpt,output}))
        return `${id}: excerpt repeats the captured suite or scope log. A manual check needs output from its own direct probe.`
    }
    for (const row of o.rows) {
      if (row.file !== undefined || !['PASS','FAIL','INCOMPLETE'].includes(row.status)) continue
      const place = locate(shared,row,ids)
      const problem = row.status !== 'INCOMPLETE' && (place.problem && !repeated ? place.problem : conflict(row.id,place.lines))
      if (problem) places.set(row.id,{problem})
      else if (!place.problem) {
        if (row.status !== 'INCOMPLETE') taken.push({id:row.id,lines:place.lines})
        places.set(row.id,{...place,sha256:shared.sha256})
      }
    }
  }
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
