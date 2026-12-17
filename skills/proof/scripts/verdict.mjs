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

// Optional leading action:/actual: lines restate the row. Only the raw output
// after them can support the claimed actual.
function output(body) {
  const lines = body.split('\n'), keys = new Set()
  while (/^(action|actual):/i.test(lines[0] ?? '') && !keys.has(lines[0].slice(0,6).toLowerCase()))
    keys.add(lines.shift().slice(0,6).toLowerCase())
  return lines.map(squash).filter(Boolean)
}

function evidence(dir, file) {
  if (!text(file)) return
  const path = join(dir,file)
  try {
    if (imageName.test(file) && validImage(dir,file)) return {sha256:digest(bytes(path))}
    if (!textName.test(file)) return
    const body = readTextFile(path)
    if (!text(body)) return
    const lines = output(body)
    return {sha256:digest(bytes(path)), body:squash(body), lines, output:lines.join(' ')}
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
  if (!text(action) || !text(actual)) return 'Missing action or actual'
  if (!text(file)) return 'Missing evidence file'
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

function observed(dir, row, check, reused) {
  if (!row) return invalid('Check omitted')
  const {status,action,actual,file,screenshot} = row
  const partial = { ...(text(action) && {action}) }
  const hash = proof(dir,file,status === 'INCOMPLETE' ? null : row)
  if (hash) Object.assign(partial,{file,sha256:hash})
  if (screenshot !== undefined) {
    const imageHash = text(screenshot) && imageName.test(screenshot) && proof(dir,screenshot)
    if (!imageHash) return status === 'INCOMPLETE' ? invalid('Invalid screenshot')
      : repairable(`Screenshot ${screenshot} is missing or not a valid static PNG/WebP with a simple name`)
    Object.assign(partial,{screenshot,screenshotSha256:imageHash})
  }
  if (status === 'INCOMPLETE') return {...partial,...invalid(text(actual) ? actual : 'Missing blocker')}
  if (check.ambiguous) return invalid('Unresolved criterion: '+check.expect)
  if (!['PASS','FAIL'].includes(status)) return repairable('Status must be PASS, FAIL or INCOMPLETE')
  if (!text(action) || !text(actual) || !hash || reused) return repairable(rejection(dir,row,reused))
  return {...partial,status,actual}
}

export function evaluate(b, o, dir, controls = []) {
  const list = checks(b,o)
  // Primary evidence must be unique. A repeated attachment is decorative
  // when independent logs already establish each outcome.
  const primary = new Map(controls.map(r=>[r.sha256,r.file]))
  const reused = new Map()
  const share = name => reused.set(name,`Evidence file ${name} is attached to more than one check or repeats another file`)
  share('suite.log'); share('scope.log')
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
  const logs = controls.map(r=>evidence(dir,r.file)).filter(e=>e?.lines)
  const copied = e => logs.some(log => (e.lines.length > 1 && log.output.includes(e.output)) ||
    (log.lines.length > 3 && e.output.includes(log.lines.slice(2).join(' '))))
  const seen = new Map()
  for (const row of o.rows) {
    const e = evidence(dir,row.file)
    if (!e?.lines?.length || reused.has(row.file)) continue
    if (['PASS','FAIL'].includes(row.status)) {
      if (seen.has(e.output))
        reused.set(row.file,`${row.id}: the same output is attached to ${seen.get(e.output)}. Give each check its own output.`)
      else if (copied(e))
        reused.set(row.file,`${row.id}: output repeats the captured suite or scope log. A manual check needs output from its own direct probe.`)
    }
    if (!seen.has(e.output)) seen.set(e.output,row.id)
  }
  const rows = list.map(check => {
    const auto = controls.find(r=>r.id===check.id)
    if (auto) {
      if (!auto.sha256 || proof(dir,auto.file)!==auto.sha256)
        throw Error('Invalid or changed '+check.id+' evidence')
      return {...check,...auto}
    }
    if (check.id==='SUITE' && text(o.suiteBlocker)) return {...check,...invalid(o.suiteBlocker)}
    const row = o.rows.find(r=>r.id===check.id)
    const result = observed(dir,row,check,reused.get(row?.file))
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
        (row.screenshot && proof(dir,row.screenshot)!==row.screenshotSha256))
      throw Error('Evidence changed for '+row.id)
  }
}
