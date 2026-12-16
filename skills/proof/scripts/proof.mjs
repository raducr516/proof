import { basename, join, resolve } from 'node:path'
import { evaluate, readTextFile } from './verdict.mjs'

let report
try {
  if (process.argv.length !== 3 || !process.argv[2]) throw Error('Director de rulare necesar')
  const dir = resolve(process.argv[2])
  const read = name => {
    try {
      return JSON.parse(readTextFile(join(dir, name)))
    } catch {
      throw Error('Fișier absent, ilizibil sau JSON invalid în ' + name)
    }
  }
  const brief = read('brief.json')
  if (!brief || typeof brief.run !== 'string') throw Error('Structură invalidă în brief.json')
  if (brief.run !== basename(dir)) throw Error('Directorul aparține altei rulări')
  report = evaluate(brief, read('observations.json'), dir)
} catch (error) {
  report = { status: 'INCOMPLETE', reason: error.message, rows: [] }
}
console.log(JSON.stringify(report, null, 2))
process.exitCode = { PASS: 0, FAIL: 1, INCOMPLETE: 2 }[report.status]
