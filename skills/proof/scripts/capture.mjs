import { spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs'
import { basename, delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { clean as scrub } from './reports.mjs'
import { create } from './files.mjs'

// Node counts an empty file as one successful top-level test. Match its raw
// TAP name before redaction, including escaped backslashes and hash signs.
function hasCases(stdout, passed) {
  let wrappers = 0, results = 0
  for (const [,name] of stdout.matchAll(/^ok \d+ - (.+)$/gm)) {
    results++
    if (existsSync(name.replace(/\\([\\#])/g,'$1'))) wrappers++
  }
  return results > wrappers && passed > wrappers
}

const SUMMARY = ['tests','suites','pass','fail','cancelled','skipped','todo']
const KEYS = [...SUMMARY,'duration_ms']
// Lines a package manager prints around a script: npm and pnpm echo the
// script as "> " lines, classic Yarn adds its version, "$ " and timing.
const NOISE = /^(?:> .*|>|yarn run v[\d.]+|\$ .*|Done in [\d.]+m?s\.)$/

// Splits stdout into complete Node TAP documents. Between documents only
// blank lines and package manager lines may appear, and only for a script.
// Anything else, or a document without its summary, is unrecognized.
function documents(stdout, script) {
  const lines = stdout.replace(/\s+$/,'').split(/\r?\n/)
  const docs = []
  for (let i = 0; i < lines.length; i++) {
    if (script && (!lines[i].trim() || NOISE.test(lines[i]))) continue
    if (lines[i] !== 'TAP version 13') return
    let counts = []
    for (i++; i < lines.length && counts.length < KEYS.length; i++) {
      const value = lines[i].startsWith('# '+KEYS[counts.length]+' ') && lines[i].slice(KEYS[counts.length].length+3)
      if (/^\d+$/.test(value) || (counts.length === SUMMARY.length && /^[\d.]+$/.test(value))) counts.push(Number(value))
      else counts = /^# tests \d+$/.test(lines[i]) ? [Number(lines[i].slice(8))] : []
    }
    if (counts.length < KEYS.length) return
    docs.push(counts)
    i--
  }
  if (docs.length) return docs
}

function classify(stdout, p, {script, added}) {
  if (p.error || p.signal || p.status == null)
    return ['INCOMPLETE','Command blocked: '+(p.error?.code || p.signal || 'no exit status')]
  const quiet = !stdout.split(/\r?\n/).some(line => line.trim() && !(script && NOISE.test(line)))
  if (p.status !== 0 && quiet && /^Could not find '/m.test(p.stderr || ''))
    return ['INCOMPLETE','Test target unavailable. Check the path or pass explicit test files.']
  if (added && p.status !== 0 && !/^TAP version 13$/m.test(stdout) && /'--test-reporter'.*'--test-reporter-destination'/.test(p.stderr || ''))
    return ['INCOMPLETE','Reporter conflict: the script sets its own --test-reporter. One more exec is allowed in this run, for example node --test with the test files.']
  const docs = documents(stdout,script)
  if (!docs) return ['INCOMPLETE','Unrecognized suite summary. Proof reads Node TAP output.']
  const [total,,passed,failed,cancelled,skipped,todo] = SUMMARY.map((_,k) => docs.reduce((sum,d) => sum+d[k],0))
  const actual = [passed+' passed', failed+' failed', skipped+' skipped',cancelled+' cancelled',todo+' todo'].join(', ')
    + (docs.length > 1 ? ' in '+docs.length+' TAP documents' : '')
  if (failed) return ['FAIL',actual]
  if (!passed || skipped || cancelled || todo || total !== passed || p.status !== 0 ||
      /^1\.\.0\s*$/m.test(stdout) || !hasCases(stdout,passed))
    return ['INCOMPLETE','Empty, partial or blocked suite. '+actual]
  return ['PASS',actual]
}

// Signs of a failing test in the output of other runners (Node spec, Jest,
// Vitest, Mocha). Matching too much only withholds the retry.
const FAILURE = [/not ok \d|[✖✕✗×] |\bFAIL(?:ED|URES?)?\b/, /\b[1-9]\d* (?:failed|failing|failures?|errors?)\b|\b(?:fail(?:ed|ures?)?|errors?)\W{1,3}[1-9]/i]

// One more capture is allowed only when the first ran and exited 0 but its
// format was unrecognized and showed no failure, or when the reporter Proof
// added got in the way of the tests. Both stay in the report.
function retry(status, actual, p) {
  return status === 'INCOMPLETE' && (actual.startsWith('Reporter conflict') || (p.status === 0 &&
    actual.startsWith('Unrecognized') && !FAILURE.some(sign => sign.test((p.stdout || '')+'\n'+(p.stderr || '')))))
}

// Refuse a missing command before anything is recorded, so the agent can
// correct a typo and retry instead of sealing a blocked suite.
export function checkCommand(argv) {
  const [name] = argv
  if (typeof name !== 'string' || !name.trim()) throw Error('Expected a test command after --')
  if (process.platform === 'win32') return
  const paths = name.includes('/') ? [name] : (process.env.PATH ?? '').split(delimiter).filter(Boolean).map(d=>join(d,name))
  const runnable = path => { try { accessSync(path,constants.X_OK); return statSync(path).isFile() } catch { return false } }
  if (!paths.some(runnable)) throw Error('Test command not found or not executable: '+name)
}

// True when the project's own scripts choose a test reporter. Adding another
// one through NODE_OPTIONS would make Node refuse to start.
function ownReporter() {
  try {
    const {scripts} = JSON.parse(readFileSync('package.json','utf8'))
    return Object.values(scripts ?? {}).some(s => String(s).includes('--test-reporter'))
  } catch {
    return false
  }
}

// A direct `node --test` gets the TAP reporter as an argument. A package
// script (npm, pnpm, yarn, node --run) gets it through NODE_OPTIONS, added to
// any options already set, unless a reporter is already chosen. The recorded
// action names the variable whenever Proof set it.
export function capture(dir, argv, file = 'suite.log') {
  checkCommand(argv)
  const [command,...args] = argv
  const name = basename(command).replace(/\.(?:exe|cmd)$/i,'')
  const env = {...process.env}
  const reporter = /--test-reporter/.test(env.NODE_OPTIONS ?? '')
  const script = ['npm','pnpm','yarn'].includes(name) || (name === 'node' && args.includes('--run'))
  if (name === 'node' && args.includes('--test') && !reporter &&
      !args.some(a => a.startsWith('--test-reporter')))
    args.splice(args.indexOf('--test')+1,0,'--test-reporter=tap')
  const added = script && !reporter && !ownReporter()
  const options = [env.NODE_OPTIONS?.trim(),'--test-reporter=tap'].filter(Boolean).join(' ')
  if (added) {
    env.PROOF_NODE_OPTIONS = env.NODE_OPTIONS ?? ''
    env.NODE_OPTIONS = options+' --require '+JSON.stringify(fileURLToPath(new URL('tap.cjs',import.meta.url)))
  }
  const action = scrub((added ? 'NODE_OPTIONS='+JSON.stringify(options+' --require tap.cjs')+' ' : '')+JSON.stringify([command,...args]))
  const start = performance.now()
  const p = spawnSync(command,args,{shell:false,encoding:'utf8',timeout:120000,env,
    killSignal:'SIGKILL',maxBuffer:1024*1024,stdio:['ignore','pipe','pipe']})
  const durationMs = Math.round(performance.now()-start)
  const stdout = p.stdout || ''
  const [status,actual] = classify(stdout,p,{script,added})
  const sha256 = create(dir,file,[action,actual,scrub(stdout),scrub(p.stderr || '')].join('\n'))
  return {id:'SUITE',status,action,actual,exitCode:p.status,signal:p.signal,durationMs,file,sha256,
    ...(retry(status,actual,p) && {retry:true})}
}
