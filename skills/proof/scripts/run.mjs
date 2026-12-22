import { existsSync, lstatSync, readdirSync, realpathSync, unlinkSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { bytes, create, digest, read, readTextFile } from './files.mjs'
import { outside, record, scope, stable, survey } from './state.mjs'
import { checks, probeLines, text } from './contract.mjs'
import { capture } from './capture.mjs'
import { LOG, evaluate, squash, textName, verifyArtifacts } from './verdict.mjs'
import { config } from './config.mjs'

const present = (dir,name) => existsSync(join(dir,name))
const hash = (dir,name) => digest(bytes(join(dir,name)))

export function directory(input) {
  if (!input) throw Error('Run directory required')
  const path = resolve(input)
  const stat = lstatSync(path)
  if (!stat.isDirectory() || (process.platform !== 'win32' && ((stat.mode & 0o077) || stat.uid !== process.getuid())))
    throw Error('Use a private run directory (mktemp -d), not a link')
  return realpathSync(path)
}

export function init(dir,noGit) {
  if (!outside('.',dir) || readdirSync(dir).some(f=> f !== 'brief.json'))
    throw Error('Use a fresh private directory outside the project containing only brief.json')
  const b = read(dir,'brief.json')
  if (b?.run !== basename(dir)) throw Error('Run name must match directory')
  const settings = config([],Object.fromEntries(['level','pdf','evidence'].filter(k=>k in b).map(k=>[k,b[k]])))
  const list = checks({...b,level:settings.level},{run:b.run,rows:[]})
  const {state,entries} = survey(noGit)
  const initial = {run:b.run,version:2,startedAt:new Date().toISOString(),root:process.cwd(),
    brief:hash(dir,'brief.json'),settings,state,scope:scope(b,state)}
  record(dir,entries)
  create(dir,'start.sha256',create(dir,'start.json',initial))
  return {run:b.run,settings,controls:list.map(c=>c.id),lines:probeLines(list)}
}

function current(dir) {
  if (!present(dir,'start.json')) throw Error('Uninitialized or legacy run. Start a fresh run with init.')
  if (bytes(join(dir,'start.sha256')).toString()!==hash(dir,'start.json'))
    throw Error('Initial record changed')
  const start = read(dir,'start.json')
  if (start.version!==2 || start.run!==basename(dir) || start.brief!==hash(dir,'brief.json'))
    throw Error('Run or brief changed. Start again with init.')
  if (present(dir,'report.json')) throw Error('Run already closed. Use replay or a new directory.')
  // The run belongs to the project it was started in, wherever the command is
  // run from. An agent that has moved into RUN would otherwise be refused.
  if (text(start.root)) process.chdir(start.root)
  if (!outside('.',dir)) throw Error('Run directory inside project')
  stable(start.state,dir)
  return start
}

// A suite record is the capture plus a receipt holding its digest. Both are
// bound to this run and to its initial record.
function receipt(dir, name, run) {
  if (bytes(join(dir,name+'.sha256')).toString() !== hash(dir,name+'.json'))
    throw Error('Suite record changed')
  const record = read(dir,name+'.json')
  if (record.run!==run || record.start!==hash(dir,'start.json') || record.suite?.id!=='SUITE')
    throw Error('Mismatched suite capture')
  return record.suite
}

const RETRY = ['suite-retry.json','suite-retry.sha256','suite-retry.log']

// The suite runs once. A second capture is allowed only when the first is
// marked retry: it exited 0 in an unrecognized format, or the reporter Proof
// added stopped the script. The report keeps both.
export async function execute(dir,argv) {
  const start = current(dir)
  const again = present(dir,'suite.json') || present(dir,'suite.log')
  const first = again && present(dir,'suite.json') && receipt(dir,'suite',start.run)
  if (again && (!first.retry || RETRY.some(name=>present(dir,name)))) throw Error('Suite already captured')
  const name = again ? 'suite-retry' : 'suite'
  const suite = await capture(dir,argv,name+'.log',read(dir,'brief.json').suiteTimeout)
  create(dir,name+'.sha256',create(dir,name+'.json',{run:start.run,start:hash(dir,'start.json'),suite}))
  // Caught here, before the probes, instead of at the end of the run.
  stable(start.state,dir,'The test command changed the project, so this run cannot be sealed.')
  return suite
}

const inputs = ['start.json','start.sha256','brief.json','observations.json','suite.json','suite.sha256']
// Retry records join the fingerprint only when present, so reports sealed
// before retries existed still replay.
function fingerprint(dir) {
  return Object.fromEntries([...inputs,...RETRY.slice(0,2).filter(name=>present(dir,name))]
    .map(name=>[name,present(dir,name) ? hash(dir,name) : null]))
}

const limit = 4 * 1024 * 1024
function rewrite(dir, file, content) {
  if (present(dir,file)) unlinkSync(join(dir,file))
  create(dir,file,content)
}

// Names Proof writes itself, which logFile may not claim.
const reserved = name => name.startsWith('proof-') || ['suite.log','suite-retry.log','scope.log'].includes(name)

// A compact observation lists passing checks that rest on their labelled log
// line in pass, and gives rows resting on the log one shared action. Each
// listed ID becomes a plain PASS row, so it still needs its own line.
function expand(raw) {
  if (raw?.pass !== undefined && (!Array.isArray(raw.pass) || !raw.pass.every(text)))
    throw Error('pass must be a list of check IDs, each resting on its labelled log line')
  const listed = Array.isArray(raw?.rows) ? raw.rows : raw && typeof raw === 'object' && raw.rows === undefined ? [] : null
  if (!listed) return raw
  const shared = row => row && typeof row === 'object' && row.file === undefined && row.output === undefined &&
    row.action === undefined && text(raw.action) ? {...row, action:raw.action} : row
  return {...raw, rows:[...listed,...(raw.pass ?? []).map(id=>({id,status:'PASS'}))].map(shared)}
}

// Rows may carry direct output inline. Proof writes the evidence file itself
// with a one-line action and actual header. The evaluator only accepts an
// actual found in the output below it. The shared log, pasted as log or saved
// by the probe as logFile, or both, is copied unchanged to its own file, and
// rows without output or file take their excerpt from it. The copy is what
// the report binds, so a later change to logFile cannot alter a sealed run.
// The run is still open, so a repaired row simply rewrites its own file.
// Rows whose evidence is already named for repair are quiet: only their own
// problems are added, not the consequences.
function inline(dir, observations) {
  const repair = [], quiet = new Set(), sources = []
  let log, broken = false
  const refuse = (id, problem) => (repair.push({id,problem}), broken = true)
  if ('logFile' in observations) {
    const name = observations.logFile
    if (!text(name) || !textName.test(name))
      refuse('logFile','logFile must be the name of a .txt or .log file directly inside the run directory, using letters, digits, _ or -')
    else if (reserved(name)) refuse('logFile',`logFile ${name} is a name Proof writes itself. Save the probe output under another name.`)
    else {
      let body
      try { body = readTextFile(join(dir,name)) } catch {}
      if (!text(body)) refuse('logFile',`logFile ${name} is missing, empty, a link, over 4 MiB or not UTF-8 text. Redirect the probe output into it.`)
      else sources.push(body)
    }
  }
  if ('log' in observations) {
    if (!text(observations.log)) refuse('log','log must be the probe output pasted as one non-empty string')
    else sources.push(observations.log)
  }
  if (!broken && sources.length) {
    const content = sources.map(s=>s.replace(/\n?$/,'\n')).join('')
    if (Buffer.byteLength(content) > limit) refuse(observations.logFile ? 'logFile' : 'log','The log is over 4 MiB. Keep only the probe output.')
    else rewrite(dir,LOG,content), log = LOG
  }
  const rows = observations.rows.map(row => {
    const flag = problem => (repair.push({id:row.id,problem}), quiet.add(row.id))
    if (typeof row?.file === 'string' && row.file.startsWith('proof-'))
      return flag('File names starting with proof- are reserved for inline output'), row
    if (typeof row?.file === 'string' && row.file === observations.logFile)
      return flag(`${row.file} is the shared log. Omit file so the row rests on its labelled line.`), row
    if (row?.output === undefined) return row
    const {output,...rest} = row
    if (!text(output)) return rest.status === 'INCOMPLETE' ? rest : (flag('Inline output is empty'), rest)
    if (rest.file !== undefined) return flag('Use either output or file, not both'), rest
    if (!/^[A-Z0-9]+$/.test(row.id)) return flag('Invalid row ID for inline output'), rest
    const file = 'proof-'+row.id+'.txt'
    const content = `action: ${squash(rest.action)}\nactual: ${squash(rest.actual)}\n\n${output.replace(/\n?$/,'\n')}`
    if (Buffer.byteLength(content) > limit) return flag(row.id+': output is over 4 MiB. Keep only the relevant part.'), rest
    rewrite(dir,file,content)
    return {...rest,file}
  })
  if (broken) for (const row of rows) if (row?.file === undefined) quiet.add(row.id)
  return {rows,log,repair,quiet,parts:log ? sources : []}
}

export function finish(dir) {
  const start = current(dir)
  const source = fingerprint(dir)
  const b = read(dir,'brief.json')
  const level = start.settings.level
  const open = repair => ({run:b.run,status:'INCOMPLETE',sealed:false,
    reason:'Evidence needs repair. The run is still open: fix only the named items from output already captured, then run the same command again. Do not retest. A check you cannot support gets status INCOMPLETE with the reason as actual.',
    repair,rows:[]})
  let raw
  const structure = []
  try {
    // The brief passed these checks at init, so any error is in the observations.
    raw = expand(source['observations.json'] ? read(dir,'observations.json') : {run:b.run,rows:[]})
    checks({...b,level},raw)
  } catch (error) {
    // Bad row IDs leave the other rows to check in the same round.
    if (!error.rows) return open([{id:'observations.json',problem:error.message}])
    structure.push({id:'observations.json',problem:error.message})
    raw = {...raw,rows:error.rows}
  }
  const written = inline(dir,raw)
  const o = {...raw,rows:written.rows,log:written.log,quiet:written.quiet,parts:written.parts}
  const controls = []
  if (source['suite.json'] || source['suite.sha256'] || present(dir,'suite.log')) {
    const first = receipt(dir,'suite',b.run)
    if (RETRY.some(name=>present(dir,name))) {
      if (!first.retry) throw Error('Mismatched suite capture')
      const {id,retry,...earlier} = first
      controls.push({...receipt(dir,'suite-retry',b.run),earlier})
    } else controls.push(first)
  }
  const draft = evaluate({...b,level},o,dir,controls)
  // One item per ID with all its problems. SCOPE is generated only when the
  // run seals, so the draft lacks it.
  const problems = new Map()
  for (const {id,problem} of [...structure,...written.repair,
    ...draft.rows.filter(r=>r.repair && !r.quiet && r.id !== 'SCOPE').map(r=>({id:r.id,problem:r.actual}))])
    problems.set(id,[...problems.get(id) ?? [],problem])
  const repair = [...problems].map(([id,list])=>({id,problem:list.join(' ')}))
  if (repair.length) return open(repair)
  const file = 'scope.log'
  const sha256 = create(dir,file,start.scope.action+'\n'+start.scope.actual+'\n')
  controls.push({...start.scope,file,sha256})
  const report = evaluate({...b,level},o,dir,controls)
  for (const row of report.rows) delete row.repair
  report.settings = start.settings
  report.startedAt = start.startedAt
  report.finishedAt = new Date().toISOString()
  verifyArtifacts(report,dir)
  stable(start.state,dir)
  const saved = create(dir,'report.json',report)
  create(dir,'manifest.json',{source,saved})
  return report
}

export function replay(dir) {
  const manifest = read(dir,'manifest.json')
  if (manifest.saved!==hash(dir,'report.json') ||
      JSON.stringify(fingerprint(dir))!==JSON.stringify(manifest.source))
    throw Error('Run inputs or report changed since finalization')
  const report = read(dir,'report.json')
  if (report.run!==basename(dir)) throw Error('Wrong run directory')
  verifyArtifacts(report,dir)
  return report
}

export function checkExport(dir) {
  const {state} = read(dir,'start.json')
  const message = 'Export requires a run directory outside the project'
  if (!outside('.',dir)) throw Error(message)
  // Replay can run from a different working directory after the run moved.
  for (let path = realpathSync(dir); ; path = dirname(path)) {
    if (digest(path) === state.project) throw Error(message)
    if (path === dirname(path)) break
  }
}

export function compare(before,after) {
  const a = new Map(before.rows.map(r=>[r.id,r]))
  const b = new Map(after.rows.map(r=>[r.id,r]))
  return {before:before.run,after:after.run,status:after.status,
    changes:[...new Set([...a.keys(),...b.keys()])].map(id=>{
      const x = a.get(id), y = b.get(id)
      const change = !x ? 'added' : !y ? 'removed'
        : x.quote!==y.quote || x.expect!==y.expect || String(x.cases)!==String(y.cases) ? 'criteria changed'
        : x.status===y.status ? 'unchanged' : x.status+' → '+y.status
      return {id,change}
    })}
}
