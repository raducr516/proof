import { spawn } from 'node:child_process'
import { accessSync, constants, existsSync, readFileSync, statSync } from 'node:fs'
import { basename, delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stripVTControlCharacters } from 'node:util'
import { clean as scrub } from './reports.mjs'
import { create } from './files.mjs'
import { FAILED, summary } from './runners.mjs'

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
    // --experimental-test-coverage adds its table after the summary.
    if (lines[i] === '# start of coverage report') {
      while (i < lines.length && lines[i] !== '# end of coverage report') i++
      if (i++ === lines.length) return
    }
    i--
  }
  if (docs.length) return docs
}

// Suites that are not TAP: read the summary their runner prints. Mixed with
// TAP, or next to a failure sign the summary does not count, it proves nothing.
function other(stdout, p) {
  const plain = stripVTControlCharacters(stdout), errors = stripVTControlCharacters(p.stderr || '')
  const found = summary(plain,errors)
  if (!found || /^TAP version 13$/m.test(plain))
    return ['INCOMPLETE','Unrecognized suite summary. Proof reads Node TAP, pytest, unittest, Jest, Vitest, Mocha, go test -v and cargo test.']
  const {runners,passed,failed,rest} = found
  // Nothing is known about the tests yet, so another exec may show them.
  if (!failed && p.status === 0 && Object.keys(rest).some(k => ['package without -v','cached package'].includes(k)))
    return ['INCOMPLETE','Unrecognized suite summary. Go shows which tests ran only with go test -v -count=1.']
  const actual = [passed+' passed', failed+' failed', ...Object.entries(rest).map(([k,n])=>n+' '+k)].join(', ')+' ('+runners.join(', ')+')'
  if (failed) return ['FAIL',actual]
  if (!passed || Object.keys(rest).length || p.status !== 0) return ['INCOMPLETE','Empty, partial or blocked suite. '+actual]
  if (FAILED.test(plain+'\n'+errors)) return ['INCOMPLETE','The output shows a failure that the summary does not count. '+actual]
  return ['PASS',actual]
}

function classify(stdout, p, {script, added}) {
  if (p.error?.code === 'ETIMEDOUT')
    return ['INCOMPLETE',`Command blocked: no result after ${p.seconds} s. A longer suite needs suiteTimeout (seconds) in the brief of a fresh run.`]
  if (p.error?.code === 'ENOBUFS') return ['INCOMPLETE','Command blocked: over 16 MiB of output']
  if (p.error || p.signal || p.status == null)
    return ['INCOMPLETE','Command blocked: '+(p.error?.code || p.signal || 'no exit status')]
  const quiet = !stdout.split(/\r?\n/).some(line => line.trim() && !(script && NOISE.test(line)))
  if (p.status !== 0 && quiet && /^Could not find '/m.test(p.stderr || ''))
    return ['INCOMPLETE','Test target unavailable. Check the path or pass explicit test files.']
  if (added && p.status !== 0 && !/^TAP version 13$/m.test(stdout) && /'--test-reporter'.*'--test-reporter-destination'/.test(p.stderr || ''))
    return ['INCOMPLETE','Reporter conflict: the script sets its own --test-reporter. One more exec is allowed in this run, for example node --test with the test files.']
  const docs = documents(stdout,script)
  if (!docs) return other(stdout,p)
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

// True when the script being run, or one it calls, chooses a test reporter.
// Adding another one through NODE_OPTIONS would make Node refuse to start. An
// unrelated script such as test:spec does not count.
function ownReporter(args) {
  try {
    const {scripts} = JSON.parse(readFileSync('package.json','utf8'))
    const all = Object.keys(scripts ?? {}), words = args.flatMap(a => a.replace(/^--run=/,'').split('='))
    const todo = all.filter(name => words.includes(name) || (name === 'test' && words.includes('t')))
    const seen = new Set(todo.length ? todo : all)
    for (const name of seen) {
      if (String(scripts[name]).includes('--test-reporter')) return true
      for (const next of all)
        if (next === 'pre'+name || next === 'post'+name || String(scripts[name]).split(/[\s;&|"'()]+/).includes(next)) seen.add(next)
    }
    return false
  } catch {
    return false
  }
}

const MiB = 1024 ** 2

// Runs the command in its own process group, so a suite that hangs or floods
// its output is stopped with everything it started, not only the package
// manager in front of it. The same holds when Proof itself is interrupted.
function run(command, args, env, seconds) {
  return new Promise(resolve => {
    const own = process.platform !== 'win32'
    const child = spawn(command,args,{shell:false,env,detached:own,stdio:['ignore','pipe','pipe']})
    const out = {stdout:[],stderr:[]}, size = {stdout:0,stderr:0}
    let error
    const kill = () => { try { own ? process.kill(-child.pid,'SIGKILL') : child.kill('SIGKILL') } catch { /* Already gone. */ } }
    const stop = code => {
      if (error) return
      error = {code}
      kill()
      // A process that left the group can still hold the pipes open.
      setTimeout(() => { child.stdout.destroy(); child.stderr.destroy() },1000).unref()
    }
    const interrupted = signal => { kill(); process.exit(signal === 'SIGINT' ? 130 : 143) }
    const signals = ['SIGINT','SIGTERM','SIGHUP']
    for (const signal of signals) process.once(signal,interrupted)
    const timer = setTimeout(stop,seconds*1000,'ETIMEDOUT')
    for (const name of ['stdout','stderr']) child[name].on('data',chunk => {
      if (error) return
      out[name].push(chunk)
      if ((size[name] += chunk.length) > 16*MiB) stop('ENOBUFS')
    })
    let settled = false
    const done = (status,signal) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      for (const name of signals) process.off(name,interrupted)
      resolve({status,signal,error,seconds,stdout:Buffer.concat(out.stdout).toString(),stderr:Buffer.concat(out.stderr).toString()})
    }
    child.on('error',e => { error ??= e; done(null,null) })
    child.on('close',done)
  })
}

// The saved log stays under the 4 MiB limit of an evidence file. The summary
// is read from the full output before the middle is dropped.
function shorten(output, keep) {
  if (output.length <= keep) return output
  const half = keep/2
  return output.slice(0,half)+`\n[${output.length-keep} characters omitted]\n`+output.slice(-half)
}

// A direct `node --test` gets the TAP reporter as an argument. A package
// script (npm, pnpm, yarn, node --run) gets it through NODE_OPTIONS, added to
// any options already set, unless a reporter is already chosen. The recorded
// action names the variable whenever Proof set it. Python is told not to write
// __pycache__, which would count as a change to a project that does not ignore it.
// A direct `go test` gets -v and -count=1, since Go prints no totals.
export async function capture(dir, argv, file = 'suite.log', seconds = 120) {
  checkCommand(argv)
  const [command,...args] = argv
  const name = basename(command).replace(/\.(?:exe|cmd)$/i,'')
  const env = {...process.env}
  const reporter = /--test-reporter/.test(env.NODE_OPTIONS ?? '')
  const script = ['npm','pnpm','yarn'].includes(name) || (name === 'node' && args.includes('--run'))
  if (name === 'node' && args.includes('--test') && !reporter &&
      !args.some(a => a.startsWith('--test-reporter')))
    args.splice(args.indexOf('--test')+1,0,'--test-reporter=tap')
  const added = script && !reporter && !ownReporter(args)
  const options = [env.NODE_OPTIONS?.trim(),'--test-reporter=tap'].filter(Boolean).join(' ')
  if (added) {
    env.PROOF_NODE_OPTIONS = env.NODE_OPTIONS ?? ''
    env.NODE_OPTIONS = options+' --require '+JSON.stringify(fileURLToPath(new URL('tap.cjs',import.meta.url)))
  }
  // Go names its tests only with -v and may answer from its cache.
  if (name === 'go' && args[0] === 'test' && !args.some(a => /^--?(?:v|json|test\.v)(?:=|$)/.test(a)))
    args.splice(1,0,'-v',...(args.some(a => /^--?count(?:=|$)/.test(a)) ? [] : ['-count=1']))
  const python = /^(?:python[\d.]*|pytest|py\.test|uv|poetry|pipenv|hatch|tox|nox)$/.test(name) && !env.PYTHONDONTWRITEBYTECODE
  if (python) env.PYTHONDONTWRITEBYTECODE = '1'
  const action = scrub((python ? 'PYTHONDONTWRITEBYTECODE=1 ' : '')+(added ? 'NODE_OPTIONS='+JSON.stringify(options+' --require tap.cjs')+' ' : '')+JSON.stringify([command,...args]))
  const start = performance.now()
  const p = await run(command,args,env,seconds)
  const durationMs = Math.round(performance.now()-start)
  const {stdout} = p
  const [status,actual] = classify(stdout,p,{script,added})
  const sha256 = create(dir,file,[action,actual,shorten(scrub(stdout),900000),shorten(scrub(p.stderr),300000)].join('\n'))
  return {id:'SUITE',status,action,actual,exitCode:p.status,signal:p.signal,durationMs,file,sha256,
    ...(retry(status,actual,p) && {retry:true})}
}
