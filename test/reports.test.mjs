import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, linkSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validImage, writeReports } from '../skills/proof/scripts/reports.mjs'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
const webp = Buffer.from('UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAgA0JaQAA3AA/vv9UAA=', 'base64')
const lossless = Buffer.from('UklGRhoAAABXRUJQVlA4TA4AAAAvAAAAAAcQEf0PRET/Aw==', 'base64')
const hash = data => createHash('sha256').update(data).digest('hex')

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'proof reports-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const write = (name, data) => writeFileSync(join(dir, name), data)
  const read = ext => readFileSync(join(dir, 'report.' + ext), 'utf8')
  return { dir, write, read }
}

test('static PNG and WebP need a safe name, regular file, dimensions and intact structure', t => {
  const { dir, write } = fixture(t)
  for (const [file, bytes] of [['a.png', png], ['b.webp', webp], ['c.webp', lossless]]) {
    write(file, bytes)
    assert.equal(validImage(dir, file), true, file)
    write(file, bytes.subarray(0, -1))
    assert.equal(validImage(dir, file), false)
  }
  write('a.png', png)
  write('bad.png', webp)
  write('bad.webp', Buffer.from(webp).fill(0, 26, 28))
  write('large.png', png)
  truncateSync(join(dir, 'large.png'), 12 * 1024 ** 2)
  symlinkSync('a.png', join(dir, 'link.png'))
  write('another.png', png)
  linkSync(join(dir, 'another.png'), join(dir, 'hard.png'))
  for (const file of ['./a.png', 'bad.png', 'bad.webp', 'large.png', 'link.png', 'hard.png', null]) {
    assert.equal(validImage(dir, file), false, String(file))
  }
})

test('reports neutralize untrusted text, summarize controls and redact local data', async t => {
  const { dir, read, write } = fixture(t)
  const log = 'Authorization: Bearer abcsecret\n/home/private-name/app\nSECRET_KEY=hunter2\n["--api-key","skippedkey"]\n' + 'x'.repeat(4096)
  write('suite.log', log)
  const attack = '<script>alert(1)</script> |\n![image](https://bad) <img src=x onerror=alert()>'
  const report = { run: 'demo', status: 'FAIL', rows: [
    { id: 'R1', quote: attack, expect: 'full', status: 'FAIL', actual: attack, action: 'open /Users/private-name/demo' },
    { id: 'R2', status: 'PASS' },
    { id: 'SUITE', status: 'INCOMPLETE', action: 'node --test --token abcsecret', actual: 'Blocked', exitCode: 2,
      file: 'suite.log', sha256: hash(log) }
  ] }
  const result = await writeReports(report, dir, { md: true, html: true })
  assert.deepEqual(result.files.sort(), ['report.html', 'report.md'])
  for (const file of result.files) assert.equal(statSync(join(dir, file)).mode & 0o077, 0)
  for (const text of [read('md'), read('html')]) {
    assert.doesNotMatch(text, /<script|<img src=x|private-name|abcsecret|hunter2|skippedkey|x{1000}/)
    for (const value of ['1/2', 'FAIL', 'SUITE', 'node --test', 'Blocked', 'Next', 'xxx']) assert.ok(text.includes(value), value)
  }
  assert.match(read('html'), /default-src 'none'/)
  assert.match(read('html'), /&lt;script&gt;/)
  assert.doesNotMatch(read('md'), /!\[image\]|\|\s*\n!|<script>/)
  assert.ok(read('md').split('\n').filter(line => line.startsWith('|')).every(line => line.split('|').length === 6))
})

test('database credentials and quoted private paths stay out of HTML and Markdown', async t => {
  const { dir, read, write } = fixture(t)
  const log = 'postgres://alice:hunter2@localhost/app\nopen "/Users/alice/Client Name/contracts"'
  write('db.log', log)
  const rows = [{ id: 'R1', status: 'FAIL', file: 'db.log', sha256: hash(log),
    action: "read '/home/bob/Project Name/notes' then retry", actual: 'mongodb+srv://bob:badpass@db.local' }]
  await writeReports({ run: 'r', status: 'FAIL', rows }, dir, { md: true, html: true })
  for (const ext of ['md', 'html']) {
    assert.doesNotMatch(read(ext), /alice|hunter2|bob|badpass|Name|contracts|notes/)
    assert.match(read(ext), /then retry/)
    assert.match(read(ext), /localhost/)
  }
})

test('evidence modes include only verified files, including direct screenshots', async t => {
  const { dir, write, read } = fixture(t)
  write('desktop.png', png)
  write('mobile.webp', webp)
  write('ok.log', 'extra log')
  write('bad.log', 'unverified')
  write('large.txt', 'too large')
  truncateSync(join(dir, 'large.txt'), 5 * 1024 ** 2)
  symlinkSync('ok.log', join(dir, 'linked.log'))
  const rows = [
    { id: 'DESKTOP', status: 'PASS', file: 'desktop.png', sha256: hash(png) },
    { id: 'MOBILE', status: 'FAIL', screenshot: 'mobile.webp', screenshotSha256: hash(webp) },
    { id: 'R1', status: 'PASS', file: 'ok.log', sha256: hash('extra log') },
    { id: 'R2', status: 'FAIL', file: 'bad.log', sha256: hash('other'), screenshot: 'mobile.webp' },
    { id: 'R3', status: 'FAIL', file: 'linked.log', sha256: hash('extra log') },
    { id: 'R4', status: 'FAIL', file: 'large.txt', sha256: hash('unused') }
  ]
  for (const evidence of ['issues', 'selected', 'all']) {
    const { warnings } = await writeReports({ run: 'demo', status: 'FAIL', rows }, dir, { html: true, evidence })
    assert.equal(warnings.length, 4)
    const html = read('html')
    assert.equal(html.includes('extra log'), evidence === 'all')
    assert.equal(html.includes('data:image/png;base64,'), evidence !== 'issues')
    assert.equal(html.split('data:image/webp;base64,').length, 2)
    assert.doesNotMatch(html, /unverified/)
  }
})

test('PDF failure falls back to private HTML without executing a report command or writing through links', async t => {
  const { dir, write, read } = fixture(t)
  write('target', 'keep')
  symlinkSync('target', join(dir, 'report.html'))
  const marker = join(dir, 'executed')
  const browser = join(dir, 'fake-browser')
  writeFileSync(browser, '#!/bin/sh\necho garbage > report.pdf\ntouch "${0%/*}/executed"\n', { mode: 0o700 })
  const report = { run: 'r', status: 'FAIL', rows: [], browser }
  const result = await writeReports(report, dir, { md: true, html: false, pdf: true, evidence: 'selected', browser: '/missing' })
  assert.ok(result.files.includes('report.html') && result.warnings.length)
  assert.match(read('html'), /FAIL/)
  assert.equal(report.status, 'FAIL')
  assert.equal(readFileSync(join(dir, 'target'), 'utf8'), 'keep')
  assert.equal(existsSync(marker), false)
  const failed = await writeReports(report, dir, { pdf: true, browser })
  assert.equal(existsSync(marker), true)
  assert.deepEqual(failed.files, ['report.html'])
  assert.ok(failed.warnings.length)
  assert.equal(existsSync(join(dir, 'report.pdf')), false)
})

test('plausible PDF markers without a valid xref target or page still trigger HTML fallback', async t => {
  const { dir } = fixture(t)
  const browser = join(dir, 'fake-browser')
  const prefix = '%PDF-1.7\n1 0 obj\n<</Type /Pages>>\nendobj\n'
  const table = 'xref\n0 2\n0000000000 65535 f \n0000000009 00000 n \ntrailer\n<</Size 2 /Root 1 0 R>>\n'
  for (const pdf of [
    '%PDF-1.7\n/Type /Pages\nstartxref\n0\n%%EOF',
    prefix.replace('/Pages', '/Page') + table + 'startxref\n4\n%%EOF',
    prefix + table + 'startxref\n' + prefix.length + '\n%%EOF'
  ]) {
    writeFileSync(browser, "#!/bin/sh\ncat > report.pdf <<'PDF'\n" + pdf + '\nPDF\n', { mode: 0o700 })
    const result = await writeReports({ run: 'r', status: 'PASS', rows: [] }, dir, { pdf: true, browser })
    assert.deepEqual(result.files, ['report.html'])
    assert.match(result.warnings.join(' '), /valid PDF/)
    assert.equal(existsSync(join(dir, 'report.pdf')), false)
  }
})

test('PROOF_CHROME overrides detection, even when missing', async t => {
  const { dir, read } = fixture(t)
  const previous = process.env.PROOF_CHROME
  t.after(() => {
    if (previous == null) delete process.env.PROOF_CHROME
    else process.env.PROOF_CHROME = previous
  })
  process.env.PROOF_CHROME = '/missing-chrome'
  const result = await writeReports({ status: 'INCOMPLETE', reason: 'Blocked <script>', rows: [] }, dir, { pdf: true })
  assert.deepEqual(result.files, ['report.html'])
  assert.match(result.warnings.join(' '), /Chromium not found/)
  assert.match(read('html'), /Blocked &lt;script&gt;/)
})

test('local Chromium prints a private PDF without retaining intermediate HTML', async t => {
  const { dir, read } = fixture(t)
  const report = { run: 'r', status: 'INCOMPLETE', reason: 'Missing brief', rows: [] }
  const result = await writeReports(report, dir, { pdf: true })
  if (result.warnings.some(w => w.includes('Chromium not found'))) return t.skip('No local Chromium')
  assert.deepEqual(result.warnings, [])
  assert.deepEqual(result.files, ['report.pdf'])
  assert.match(read('pdf'), /^%PDF-/)
  assert.match(read('pdf'), /%%EOF\s*$/)
  assert.equal(statSync(join(dir, 'report.pdf')).mode & 0o077, 0)
  assert.equal(existsSync(join(dir, 'report.html')), false)
})

test('a row on the shared log shows only its lines and never part of a key block', async t => {
  const { dir, read, write } = fixture(t)
  const log = 'R1 saved\n-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----\nR2 kept\n'
  write('proof-log.txt', log)
  const row = (id, lines) => ({ id, status: 'FAIL', file: 'proof-log.txt', sha256: hash(log), lines })
  await writeReports({ run: 'r', status: 'FAIL', rows: [row('R1', [1, 1]), row('R2', [3, 3]), row('R3', [5, 5])] }, dir, { md: true })
  const md = read('md')
  assert.doesNotMatch(md, /MIIEvQ/)
  assert.match(md, /proof-log\.txt line 5/)
  const r1 = md.split('\n## ').find(s => s.startsWith('R1\n'))
  assert.match(r1, /R1 saved/)
  assert.doesNotMatch(r1, /R2 kept/)
})
