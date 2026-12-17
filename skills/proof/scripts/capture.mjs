import { spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { basename, delimiter, join } from 'node:path'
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

function classify(stdout, p) {
  if (p.error || p.signal || p.status == null)
    return ['INCOMPLETE','Command blocked: '+(p.error?.code || p.signal || 'no exit status')]
  if (p.status !== 0 && !stdout.trim() && /^Could not find '/.test(p.stderr || ''))
    return ['INCOMPLETE','Test target unavailable. Check the path or pass explicit test files.']
  const tap = stdout.match(/^# tests (\d+)\r?\n# suites \d+\r?\n# pass (\d+)\r?\n# fail (\d+)\r?\n# cancelled (\d+)\r?\n# skipped (\d+)\r?\n# todo (\d+)\r?\n# duration_ms [\d.]+\s*$/m)
  if (!tap || !stdout.startsWith('TAP version 13') || !stdout.endsWith(tap[0]))
    return ['INCOMPLETE','Unrecognized suite summary. Use the Node TAP reporter.']
  const [total,passed,failed,cancelled,skipped,todo] = tap.slice(1).map(Number)
  const actual = [passed+' passed', failed+' failed', skipped+' skipped',cancelled+' cancelled',todo+' todo'].join(', ')
  if (failed) return ['FAIL',actual]
  if (!passed || skipped || cancelled || todo || total !== passed || p.status !== 0 ||
      /^1\.\.0\s*$/m.test(stdout) || !hasCases(stdout,passed))
    return ['INCOMPLETE','Empty, partial or blocked suite. '+actual]
  return ['PASS',actual]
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

export function capture(dir, argv) {
  checkCommand(argv)
  const [command,...args] = argv
  if (/^node(?:\.exe)?$/.test(basename(command)) && args.includes('--test') &&
      !args.some(a => a.startsWith('--test-reporter')))
    args.splice(args.indexOf('--test')+1,0,'--test-reporter=tap')
  const action = scrub(JSON.stringify([command,...args]))
  const start = performance.now()
  const p = spawnSync(command,args,{shell:false,encoding:'utf8',timeout:120000,
    killSignal:'SIGKILL',maxBuffer:1024*1024,stdio:['ignore','pipe','pipe']})
  const durationMs = Math.round(performance.now()-start)
  const stdout = p.stdout || ''
  const [status,actual] = classify(stdout,p)
  const file = 'suite.log'
  const sha256 = create(dir,file,[action,actual,scrub(stdout),scrub(p.stderr || '')].join('\n'))
  return {id:'SUITE',status,action,actual,exitCode:p.status,signal:p.signal,durationMs,file,sha256}
}
