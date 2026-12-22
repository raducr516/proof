import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { accessSync, closeSync, constants, fstatSync, lstatSync, mkdtempSync, openSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify, stripVTControlCharacters } from 'node:util'
import { crc32 } from 'node:zlib'

const MiB = 1024 ** 2

// Size-check the descriptor, then read at most that many bytes even if the file grows.
function read(dir, name, limit) {
  const path = join(dir, name)
  if (!lstatSync(dir).isDirectory() || !lstatSync(path).isFile()) throw Error('Unsafe path')
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const file = fstatSync(fd)
    if (!file.isFile() || file.nlink !== 1 || !file.size || file.size > limit) throw Error('Unsafe file')
    const bytes = Buffer.alloc(file.size)
    let offset = 0
    while (offset < bytes.length) {
      const n = readSync(fd, bytes, offset, bytes.length - offset)
      if (!n) throw Error('Truncated file')
      offset += n
    }
    if (fstatSync(fd).size !== bytes.length) throw Error('Changed size')
    return bytes
  } finally {
    closeSync(fd)
  }
}

// Static screenshots only. Validate containers and dimensions, without decoding pixels.
function pngSize(b) {
  if (b.toString('hex', 0, 8) !== '89504e470d0a1a0a') return
  const depths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] }
  if (!depths[b[25]]?.includes(b[24])) return
  let data = false
  for (let i = 8; i + 12 <= b.length;) {
    const size = b.readUInt32BE(i)
    const type = b.toString('latin1', i + 4, i + 8)
    const end = i + 8 + size
    if (end + 4 > b.length || crc32(b.subarray(i + 4, end)) !== b.readUInt32BE(end)) return
    if (i === 8 && (size !== 13 || type !== 'IHDR' || b[26] || b[27] || b[28] > 1)) return
    if (type === 'acTL' || (i !== 8 && type === 'IHDR')) return
    if (type === 'IDAT' && size && !data) {
      if ((b[i + 8] & 15) !== 8) return
      data = true
    }
    if (type === 'IEND' && !size && data && end + 4 === b.length) return [b.readUInt32BE(16), b.readUInt32BE(20)]
    i = end + 4
  }
}

function webpSize(b) {
  if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP' ||
      b.readUInt32LE(4) !== b.length - 8) return
  let canvas, frame
  for (let i = 12; i < b.length;) {
    const type = b.toString('latin1', i, i + 4)
    const size = b.readUInt32LE(i + 4)
    const p = i + 8
    if (p + size + (size % 2) > b.length) return
    if (type === 'VP8X') {
      if (i !== 12 || size !== 10 || b[p] & 2) return
      canvas = [1 + b.readUIntLE(p + 4, 3), 1 + b.readUIntLE(p + 7, 3)]
    } else if (type === 'VP8L') {
      if (frame || size <= 5 || b[p] !== 47 || b[p + 4] & 224) return
      const bits = b.readUInt32LE(p + 1)
      frame = [1 + (bits & 16383), 1 + ((bits >>> 14) & 16383)]
    } else if (type === 'VP8 ') {
      if (frame || size <= 10 || b[p] & 1 || b.readUIntBE(p + 3, 3) !== 0x9d012a) return
      frame = [b.readUInt16LE(p + 6) & 16383, b.readUInt16LE(p + 8) & 16383]
    } else if (!canvas || type === 'ANIM' || type === 'ANMF') return
    i = p + size + (size % 2)
  }
  if (!canvas || (frame && canvas[0] === frame[0] && canvas[1] === frame[1])) return frame
}

function screenshot(dir, name) {
  if (typeof name !== 'string' || !/^[a-zA-Z0-9_-]+\.(png|webp)$/.test(name)) throw Error('Invalid image name')
  const bytes = read(dir, name, 8 * MiB)
  const type = name.split('.')[1]
  const [width, height] = (type === 'png' ? pngSize(bytes) : webpSize(bytes)) ?? []
  if (!width || !height || width * height > 24000000 || Math.max(width, height) > 16384) throw Error('Invalid screenshot')
  return { type, bytes, width, height }
}

export function validImage(dir, name) {
  try {
    screenshot(dir, name)
    return true
  } catch {
    return false
  }
}

const privateKey = /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g

export function clean(value) {
  return stripVTControlCharacters(String(value ?? ''))
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(privateKey, '[redacted]')
    .replace(/\b(?:authorization|cookie|set-cookie)["']?\s*[:=][^\r\n]*/gi, '[redacted]')
    .replace(/\bBearer\s+\S+/gi, '[redacted]')
    .replace(/\b([a-z][a-z0-9+.-]{0,40}:\/\/)[^\s/"<>]+@/gi, '$1[redacted]@')
    .replace(/\b[\w-]{0,40}(?:secret|password|passwd|token|api[_-]?key|private[_-]?key)[\w-]{0,20}["']?(?:[ \t]*[:=,][ \t]*|[ \t]+)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi, '[redacted]')
    .replace(/\b(?:gh[pousr]_|github_pat_|sk-|AKIA|xox[baprs]-)[\w-]{8,}/g, '[redacted]')
    .replace(/(["'])(?:\/(?:Users|home|root|tmp|private|var\/folders)\/|[a-z]:[\\/]|~\/)[^\r\n]*?\1/gi, '$1[private path]$1')
    .replace(/(?:\/(?:Users|home|root|tmp|private|var\/folders)\/|\b[a-z]:[\\/]|~\/)[^\s"'<>]*/gi, '[private path]')
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escape = value => clean(value).replace(/[&<>"']/g, c => entities[c])
const mdText = value => escape(value).replace(/[\r\n]+/g, ' ').replace(/[\\|`*_[\]~!]/g, c => '&#' + c.charCodeAt(0) + ';')

function evidenceFor(dir, rows, mode, warnings) {
  const images = []
  const notes = new Map()
  let budget = 32 * MiB
  const priority = r => r.status !== 'PASS' ? 0 : ['DESKTOP', 'MOBILE', 'CONSOLE', 'SUITE'].includes(r.id) ? 1 : 2
  for (const row of [...rows].sort((a, b) => priority(a) - priority(b))) {
    if (priority(row) > ({ issues: 0, selected: 1, all: 2 }[mode] ?? 1)) continue
    const details = []
    notes.set(row, details)
    for (const [file, digest] of [[row.file, row.sha256], [row.screenshot, row.screenshotSha256]]) {
      if (!file) continue
      try {
        if (!/^[a-f0-9]{64}$/.test(digest)) throw Error()
        const log = file === row.file && typeof file === 'string' && /^[a-zA-Z0-9_-]+\.(txt|log)$/.test(file)
        const image = log ? null : screenshot(dir, file)
        const bytes = image?.bytes ?? read(dir, file, 4 * MiB)
        if (createHash('sha256').update(bytes).digest('hex') !== digest) throw Error()
        if (image) {
          if (bytes.length > budget) throw Error()
          budget -= bytes.length
          images.push({ row, file, ...image })
        } else {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
          if (text.includes('\0')) throw Error()
          // A row resting on the shared log shows only its own lines. Key
          // blocks are redacted first, keeping line numbers, so a slice
          // cannot expose the middle of one.
          const span = lines(row)
          const shown = span ? text.replace(privateKey, block => '[redacted]' + '\n'.repeat(block.split('\n').length - 1))
            .split('\n').slice(span[0] - 1, span[1]).join('\n') : text
          const excerpt = clean(shown.slice(0, 4096)).trim()
          details.push(excerpt.split('\n', 10).join('\n').slice(0, 700))
        }
      } catch {
        const warning = clean(row.id) + ' · Evidence omitted. Check the file, size and digest.'
        warnings.push(warning)
        details.push(warning)
      }
    }
  }
  return { notes, images }
}

const lines = ({ lines: span }) => Array.isArray(span) && span.length === 2 && span.every(Number.isSafeInteger) &&
  span[0] >= 1 && span[0] <= span[1] ? span : null
const where = row => {
  const span = lines(row)
  return row.file && span ? row.file + (span[0] === span[1] ? ' line ' + span[0] : ' lines ' + span.join('–')) : row.file
}

function summary({ rows, reason, status }) {
  const requirements = rows.filter(r => /^R\d+$/.test(r.id))
  const ids = result => rows.filter(r => r.status === result).map(r => r.id).join(', ')
  const suite = rows.find(r => r.id === 'SUITE')
  const blockers = rows.filter(r => r.status === 'INCOMPLETE').map(r => [r.id, r.actual].filter(Boolean).join(' · '))
  const next = status === 'FAIL' ? 'Address the failed checks and verify again.'
    : status === 'PASS' ? 'All required checks passed.' : 'Resolve the blockers and repeat the missing checks.'
  return [
    ['Requirements', requirements.filter(r => r.status === 'PASS').length + '/' + requirements.length + ' confirmed'],
    ['Failed', ids('FAIL')],
    ['Blockers', [reason, ...blockers].filter(Boolean).join(' · ')],
    ['Suite', suite && [suite.action, suite.exitCode != null && 'exit ' + suite.exitCode, suite.actual].filter(Boolean).join(' · ')],
    ['Next action', next]
  ].filter(([, value]) => value)
}

const headers = ['Check', 'Result', 'Expected', 'Observed']
const cells = row => [row.id, row.status, row.expect, row.actual]

function details(row, notes) {
  return [
    ['Request', row.quote],
    ['Cases', row.cases?.join(', ')],
    ['Action', row.action],
    ['Exit code', row.exitCode],
    ['Earlier attempt', row.earlier && [row.earlier.action, 'exit ' + row.earlier.exitCode, row.earlier.actual, row.earlier.file].join(' · ')],
    ['Files', [where(row), row.screenshot].filter(Boolean).join(' · ')],
    ...(notes.get(row) ?? []).map(note => ['Evidence', note])
  ].filter(([, value]) => value != null && value !== '')
}

function markdown(report, { notes }) {
  const table = values => '| ' + values.map(mdText).join(' | ') + ' |'
  const field = ([key, value]) => '**' + key + '** · ' + mdText(value)
  const lines = [
    '# Proof · ' + mdText(report.status), '', 'Run · ' + mdText(report.run), '',
    summary(report).map(field).join('\n\n'), '',
    table(headers), table(headers.map(() => '---')), ...report.rows.map(row => table(cells(row)))
  ]
  for (const row of report.rows) {
    const fields = details(row, notes)
    if (fields.length) lines.push('', '## ' + mdText(row.id), '', fields.map(field).join('\n\n'))
  }
  return lines.join('\n') + '\n'
}

const style = `
@page{size:A4;margin:16mm}
*{box-sizing:border-box}
body{margin:0 auto;max-width:1060px;padding:4vw;color:#192838;font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
header{display:flex;align-items:baseline;justify-content:space-between;gap:1em;border-bottom:3px solid #12283d}
h1,h2,h3{line-height:1.2;break-after:avoid}
h1{font-size:2rem;margin:.5em 0;letter-spacing:-.04em}
h2{font-size:1.28rem;margin:2em 0 .65em}
h3{font-size:1rem;margin:0 0 .6em}
[data-status=FAIL]{color:#a12718}
[data-status=INCOMPLETE]{color:#895109}
[data-status=PASS]{color:#12654e}
dl{display:grid;grid-template-columns:8em 1fr;gap:.45em 1em;margin:.9em 0}
dt,small,figcaption{color:#4a6074}
dd,figure{margin:0}
table{width:100%;border-collapse:collapse;text-align:left;table-layout:fixed}
td,th{vertical-align:top;border-bottom:1px solid #d4dfe8;padding:.6em .6em .6em 0}
th{border-color:#74889c}
th:first-child,th:nth-child(2){width:17%}
.gallery{display:grid;grid-template-columns:1fr 1fr;gap:1em;align-items:start}
.pair{grid-template-columns:2.7fr 1fr}
img{display:block;width:100%;max-height:62vh;object-fit:contain;object-position:top left;border:1px solid #d4dfe8}
figcaption{margin:.5em 0 1.5em;font-size:.88em}
article{border-top:1px solid #d4dfe8;padding:1em 0 .2em}
pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font: .88em/1.5 ui-monospace,monospace}
@media screen and (max-width:640px){
  body{font-size:14px}.gallery,dl{display:block}dl dt{margin-top:.7em}
  table,thead,tbody,tr,td{display:block}thead{display:none}td{border:0;padding:0}
  td:first-child,td:nth-child(2){display:inline-block;margin-right:1em;font-weight:bold}
  td:nth-child(3):before{content:"Expected · "}td:nth-child(4):before{content:"Observed · "}
  tr{padding:.75em 0;border-bottom:1px solid #d4dfe8}
}
@media print{
  body{padding:0;font-size:10pt}article,tr,figure,.pair{break-inside:avoid}
  article{padding:.42em 0}article dl{margin:0;gap:.15em 1em}h3{margin-bottom:.2em}
  figcaption{margin-bottom:0}h2{margin-top:1.35em}img{max-height:155mm}
}`

function html(report, { images, notes }) {
  const status = value => `<strong data-status="${escape(value)}">${escape(value)}</strong>`
  const fields = list => '<dl>' + list.map(([k, v]) =>
    `<dt>${k}</dt><dd>${k === 'Evidence' ? '<pre>' + escape(v) + '</pre>' : escape(v)}</dd>`).join('') + '</dl>'
  const row = r => '<tr>' + cells(r).map((v, i) => '<td>' + (i === 1 ? status(v) : escape(v)) + '</td>').join('') + '</tr>'
  const figure = ({ row, width, height, file, type, bytes }) => `<figure>
    <h3>${escape(row.id)} · ${status(row.status)}</h3>
    <img alt="${escape(file)}" src="data:image/${type};base64,${bytes.toString('base64')}">
    <figcaption>${width} × ${height} · ${[row.action, row.actual].filter(Boolean).map(escape).join(' · ')}</figcaption>
  </figure>`
  const pair = ['DESKTOP', 'MOBILE'].map(id => images.find(i => i.row.id === id)).filter(Boolean)
  const gallery = images.filter(i => !pair.includes(i))
  const articles = report.rows.map(r => {
    const list = details(r, notes)
    return list.length ? `<article><h3>${escape(r.id)} · ${status(r.status)}</h3>${fields(list)}</article>` : ''
  }).join('')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Proof · ${escape(report.status)}</title><style>${style}</style></head>
<body><header><h1>Proof · ${status(report.status)}</h1><small>Run · ${escape(report.run)}</small></header>
${fields(summary(report))}
${report.rows.length ? `<h2>Checks</h2><table><thead><tr>${headers.map(h => '<th>' + h + '</th>').join('')}</tr></thead>
<tbody>${report.rows.map(row).join('')}</tbody></table>` : ''}
${images.length ? '<h2>Screenshots</h2>' : ''}
${pair.length ? `<div class="gallery${pair.length === 2 ? ' pair' : ''}">${pair.map(figure).join('')}</div>` : ''}
${gallery.length ? `<div class="gallery">${gallery.map(figure).join('')}</div>` : ''}
${articles ? '<h2>Details</h2>' + articles : ''}
</body></html>\n`
}

function chromium(explicit = process.env.PROOF_CHROME) {
  function executable(file) {
    try {
      if (!isAbsolute(file)) return false
      accessSync(file, constants.X_OK)
      return statSync(file).isFile()
    } catch { return false }
  }
  if (explicit != null) return executable(explicit) ? explicit : null
  const cache = join(homedir(), process.platform === 'darwin' ? 'Library/Caches' : '.cache', 'ms-playwright')
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'
  ]
  try {
    for (const dir of readdirSync(cache).sort().reverse()) {
      if (!/^chromium_headless_shell-\d+$/.test(dir)) continue
      for (const folder of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64', 'chrome-headless-shell-linux64'])
        candidates.push(join(cache, dir, folder, 'chrome-headless-shell'))
    }
  } catch { /* Optional local cache. */ }
  return candidates.find(executable)
}

// Chromium writes one classic xref table with fixed-width entries. Follow an
// in-use entry to its page dictionary instead of trusting arbitrary PDF markers.
function validPdf(data) {
  const trailer = data.subarray(-1024).toString('latin1').match(/startxref\s+(\d+)\s+%%EOF\s*$/)
  const offset = Number(trailer?.[1])
  if (!/^%PDF-\d\.\d/.test(data.toString('latin1', 0, 8)) || !(offset > 8 && offset < data.length)) return false
  const table = data.toString('latin1', offset, offset + 64).match(/^xref\r?\n0 (\d+)\r?\n/)
  if (!table) return false
  const first = offset + table[0].length
  const end = first + 20 * Number(table[1])
  if (end > data.length || data.toString('latin1', end, end + 7) !== 'trailer') return false
  for (let id = 1, i = first + 20; i < end; id++, i += 20) {
    const entry = data.toString('latin1', i, i + 20).match(/^(\d{10}) 00000 n\s+$/)
    if (!entry) continue
    const pos = Number(entry[1])
    if (pos >= offset) continue
    const object = data.toString('latin1', pos, pos + 80)
    if (object.startsWith(id + ' 0 obj') && /^\d+ 0 obj\s*<<\s*\/Type\s*\/Page\b/.test(object)) return true
  }
  return false
}

async function printPdf(browser, content) {
  const dir = mkdtempSync(join(tmpdir(), 'proof-print-'))
  try {
    const source = join(dir, 'report.html')
    writeFileSync(source, content, { flag: 'wx', mode: 0o600 })
    await promisify(execFile)(browser, [
      '--headless', '--disable-background-networking', '--disable-extensions', '--no-first-run',
      '--disable-sync', '--no-pdf-header-footer', '--user-data-dir=' + join(dir, 'profile'),
      '--print-to-pdf=' + join(dir, 'report.pdf'), pathToFileURL(source).href
    ], { cwd: dir, timeout: 30000, killSignal: 'SIGKILL' })
    const data = read(dir, 'report.pdf', 64 * MiB)
    if (!validPdf(data)) throw Error('Invalid PDF')
    return data
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

// Publish only a complete private file. Renaming replaces links without following them.
function publish(dir, name, data) {
  if (!lstatSync(dir).isDirectory()) throw Error('Unsafe report directory')
  const tmp = join(dir, '.' + randomUUID())
  try {
    writeFileSync(tmp, data, { mode: 0o600, flag: 'wx' })
    renameSync(tmp, join(dir, name))
  } finally {
    rmSync(tmp, { force: true })
  }
}

export async function writeReports(report, dir, options = {}) {
  const files = [], warnings = []
  const { md, html: wantHtml, pdf, evidence = 'selected', browser } = options
  if (!md && !wantHtml && !pdf) return { files, warnings }
  const attachments = evidenceFor(dir, report.rows, evidence, warnings)
  function save(name, data) {
    try {
      publish(dir, name, data)
      files.push(name)
      return true
    } catch {
      warnings.push('Could not write ' + name + '. Check the report directory and permissions.')
      return false
    }
  }
  if (md) save('report.md', markdown(report, attachments))
  if (wantHtml || pdf) {
    const content = html(report, attachments)
    if (pdf) {
      const executable = chromium(browser)
      if (!executable) warnings.push('Chromium not found. Set PROOF_CHROME to an absolute executable path.')
      else {
        try {
          save('report.pdf', await printPdf(executable, content))
        } catch (error) {
          warnings.push(error.killed ? 'Chromium timed out.' : 'Chromium could not produce a valid PDF.')
        }
      }
    }
    const fallback = pdf && !files.includes('report.pdf')
    if ((wantHtml || fallback) && save('report.html', content) && fallback)
      warnings.push('PDF unavailable. Open report.html instead.')
  }
  return { files, warnings }
}
