import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, readlinkSync, realpathSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { openSync, readSync, closeSync, constants } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { create, digest, read } from './files.mjs'

const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args], {
  stdio:['ignore','pipe','pipe'], encoding:'utf8', maxBuffer:64*1024*1024
})
const paths = (...args) => git(...args).split('\0').filter(Boolean)
const matches = (file, rule) => file === rule || file.startsWith(rule + '/')

export function outside(root, dir) {
  const rel = relative(realpathSync(root), realpathSync(dir))
  return rel === '..' || rel.startsWith('..'+sep)
}

function hashFile(file) {
  const hash = createHash('sha256')
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const buffer = Buffer.allocUnsafe(65536)
    let size
    while ((size = readSync(fd,buffer)) > 0) hash.update(buffer.subarray(0,size))
    return hash.digest('hex')
  } finally {
    closeSync(fd)
  }
}

function fileState(name) {
  const stat = lstatSync(name,{throwIfNoEntry:false})
  if (!stat) return [name,'deleted']
  if (stat.isSymbolicLink()) return [name,'link',digest(readlinkSync(name))]
  if (stat.isDirectory()) return nested(name)
  if (!stat.isFile()) throw Error('Unsupported source entry (special file): '+name)
  return [name,stat.mode,hashFile(name)]
}

// Git lists a submodule, a worktree or another nested repository as one
// entry. Its commit and its own non-ignored files stand for its content.
function nested(name) {
  const dir = name.replace(/\/$/,'')
  if (!existsSync(join(dir,'.git'))) return [name,'directory']
  let head = null
  try { head = git('-C',dir,'rev-parse','--verify','--quiet','HEAD').trim() } catch { /* No commit yet. */ }
  const files = paths('-C',dir,'ls-files','--cached','--others','--exclude-standard','-z')
  return [name,'repository',digest(JSON.stringify([head,[...new Set(files)].sort().map(file=>fileState(join(dir,file)))]))]
}

function walk(root = '') {
  return readdirSync(root || '.',{withFileTypes:true}).flatMap(entry => {
    if (entry.name === '.git') throw Error('Git metadata found in --no-git mode')
    const name = join(root,entry.name)
    return entry.isDirectory() ? walk(name) : [name]
  })
}

function listing(noGit) {
  const files = noGit ? walk() : paths('ls-files','--cached','--others','--exclude-standard','-z')
  return [...new Set(files)].sort().map(fileState)
}

// The state that must not change, and the entries it was computed from.
export function survey(noGit) {
  const root = realpathSync('.')
  const project = digest(root)
  if (!noGit && realpathSync(git('rev-parse','--show-toplevel').trimEnd()) !== root)
    throw Error('Start Proof at the Git project root')
  const entries = listing(noGit)
  const state = {project,noGit, tree:digest(JSON.stringify(entries))}
  if (!noGit) {
    state.head = git('rev-parse','--verify','HEAD').trim()
    state.index = digest(git('ls-files','--stage','-z'))
    state.status = digest(git('status','--porcelain=v1','--untracked-files=all','-z'))
  }
  return {state,entries}
}

// File digests at init, only used to name what changed later. The state in
// start.json decides, so a missing or oversized list costs detail, not safety.
const LIST = 'files.json'
const perFile = entries => Object.fromEntries(entries.map(([name,...rest]) => [name,digest(JSON.stringify(rest)).slice(0,16)]))
export function record(dir, entries) {
  const content = JSON.stringify(perFile(entries))
  if (Buffer.byteLength(content) < 4*1024*1024) create(dir,LIST,content)
}

function changes(dir, entries) {
  try {
    const before = read(dir,LIST), after = perFile(entries)
    const names = [...new Set([...Object.keys(before),...Object.keys(after)])].filter(name => before[name] !== after[name])
    return names.length ? ' Changed: '+names.slice(0,5).join(', ')+(names.length > 5 ? ` and ${names.length-5} more` : '')+'.' : ''
  } catch {
    return ''
  }
}

export function stable(start, dir, cause = 'Project or source state changed during verification.') {
  const {state,entries} = survey(start.noGit)
  if (JSON.stringify(start) !== JSON.stringify(state))
    throw Error(cause+changes(dir,entries)+' Start a fresh run.')
}

// Files that git diff leaves out because of an assume-unchanged or
// skip-worktree flag, although they differ from the index.
function hidden() {
  const flagged = paths('ls-files','-v','-z').filter(line => /^[a-zS] /.test(line)).map(line => line.slice(2))
  return flagged.filter(file => {
    const stat = lstatSync(file,{throwIfNoEntry:false})
    // A sparse checkout leaves skip-worktree files out on purpose.
    if (!stat) return !paths('ls-files','-t','-z','--',file).some(line => line.startsWith('S '))
    if (!stat.isFile()) return true
    const [,oid] = git('ls-files','--stage','-z','--',file).split(' ')
    return git('hash-object','--',file).trim() !== oid
  })
}

// Untracked files of the Proof copy that is running, when it was installed in
// the project and not committed. They are not part of the checked work.
function ownFiles(fresh) {
  const skill = relative(realpathSync('.'),realpathSync(fileURLToPath(new URL('..',import.meta.url)))).split(sep).join('/')
  if (!['.claude/skills/proof','.agents/skills/proof'].includes(skill)) return []
  const known = /^(?:LICENSE|SKILL\.md|agents\/openai\.yaml|references\/setup\.md|scripts\/[a-z]+\.[mc]js)$/
  return [...fresh].filter(file => file.startsWith(skill+'/') && known.test(file.slice(skill.length+1)))
}

export function scope(b, state) {
  const result = (status,actual) => ({id:'SCOPE',status,action:state.noGit
    ? 'Compare source digests' : 'Compare Git baseline, index, working tree and untracked paths',actual})
  if (state.noGit) {
    if (b.base !== null || b.allowedPaths || b.forbiddenPaths || b.preexisting || !b.stabilityOnly)
      return result('INCOMPLETE','No Git history for path attribution')
    return result('PASS','Source stability only. No Git history or prior change attribution.')
  }
  if (b.base !== 'HEAD' && !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(b.base ?? ''))
    return result('INCOMPLETE','Initial Git state unknown')
  const base = b.base === 'HEAD' ? state.head : b.base
  try {
    git('merge-base','--is-ancestor',base,state.head)
  } catch {
    return result('INCOMPLETE','Cannot resolve or attribute Git baseline')
  }
  const diff = ['--ignore-submodules=none','--no-ext-diff','--no-textconv','--no-renames','--name-only','-z']
  const fresh = new Set(paths('ls-files','--others','--exclude-standard','-z'))
  const changed = new Set([...paths('diff',...diff,base,'--'),
    ...paths('diff','--cached',...diff,base,'--'), ...paths('diff',...diff,'--'), ...fresh])
  const excluded = [], own = ownFiles(fresh)
  for (const file of own) changed.delete(file)
  for (const [file, hash] of Object.entries(b.preexisting ?? {})) {
    if (!fresh.has(file))
      return result('INCOMPLETE','Cannot attribute prior file: '+file)
    if (lstatSync(file).isFile() && hashFile(file) === hash) {
      excluded.push(file)
      changed.delete(file)
    }
  }
  const beyond = file => b.forbiddenPaths?.some(rule => matches(file,rule)) ||
    (b.allowedPaths && !b.allowedPaths.some(rule => matches(file,rule)))
  const out = [...changed].filter(beyond)
  const detail = 'Base '+base+'; changes '+JSON.stringify([...changed])+'; prior '+JSON.stringify(excluded)
    +(own.length ? `; ${own.length} untracked files of the installed Proof skill left out` : '')
  if (out.length) return result('FAIL','Outside scope '+JSON.stringify(out)+'. '+detail)
  // The flag may be the user's own and older than the task, so it is no proof
  // of a violation, but the change cannot be ruled out either.
  const unseen = hidden().filter(file => b.noPathLimits || beyond(file))
  if (unseen.length)
    return result('INCOMPLETE','Changes hidden from Git by assume-unchanged or skip-worktree: '+JSON.stringify(unseen)+'. '+detail)
  if (!b.allowedPaths && !b.forbiddenPaths && !b.noPathLimits && changed.size)
    return result('INCOMPLETE','No path rules supplied. '+detail)
  return result('PASS',(b.noPathLimits ? 'The task states no path limits. ' : '')+detail)
}
