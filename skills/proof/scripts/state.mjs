import { execFileSync } from 'node:child_process'
import { lstatSync, readdirSync, readlinkSync, realpathSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { openSync, readSync, closeSync, constants } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { digest } from './files.mjs'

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
  if (!stat.isFile()) throw Error('Unsupported source entry (submodule or special file)')
  return [name,stat.mode,hashFile(name)]
}

function walk(root = '') {
  return readdirSync(root || '.',{withFileTypes:true}).flatMap(entry => {
    if (entry.name === '.git') throw Error('Git metadata found in --no-git mode')
    const name = join(root,entry.name)
    return entry.isDirectory() ? walk(name) : [name]
  })
}

export function snapshot(noGit) {
  const root = realpathSync('.')
  const project = digest(root)
  if (!noGit && realpathSync(git('rev-parse','--show-toplevel').trimEnd()) !== root)
    throw Error('Start Proof at the Git project root')
  const files = noGit ? walk() : paths('ls-files','--cached','--others','--exclude-standard','-z')
  const entries = [...new Set(files)].sort().map(fileState)
  const state = {project,noGit, tree:digest(JSON.stringify(entries))}
  if (!noGit) {
    state.head = git('rev-parse','--verify','HEAD').trim()
    state.index = digest(git('ls-files','--stage','-z'))
    state.status = digest(git('status','--porcelain=v1','--untracked-files=all','-z'))
  }
  return state
}

export function stable(start) {
  if (JSON.stringify(start) !== JSON.stringify(snapshot(start.noGit)))
    throw Error('Project or source state changed during verification. Start a fresh run.')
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
  const diff = ['--no-ext-diff','--no-textconv','--no-renames','--name-only','-z']
  const fresh = new Set(paths('ls-files','--others','--exclude-standard','-z'))
  const changed = new Set([...paths('diff',...diff,base,'--'),
    ...paths('diff','--cached',...diff,base,'--'), ...paths('diff',...diff,'--'), ...fresh])
  const excluded = []
  for (const [file, hash] of Object.entries(b.preexisting ?? {})) {
    if (!fresh.has(file))
      return result('INCOMPLETE','Cannot attribute prior file: '+file)
    if (lstatSync(file).isFile() && hashFile(file) === hash) {
      excluded.push(file)
      changed.delete(file)
    }
  }
  const out = [...changed].filter(file =>
    b.forbiddenPaths?.some(rule => matches(file,rule)) ||
    (b.allowedPaths && !b.allowedPaths.some(rule => matches(file,rule))))
  const detail = 'Base '+base+'; changes '+JSON.stringify([...changed])+'; prior '+JSON.stringify(excluded)
  if (out.length) return result('FAIL','Outside scope '+JSON.stringify(out)+'. '+detail)
  if (!b.allowedPaths && !b.forbiddenPaths && !b.noPathLimits && changed.size)
    return result('INCOMPLETE','No path rules supplied. '+detail)
  return result('PASS',(b.noPathLimits ? 'The task states no path limits. ' : '')+detail)
}
