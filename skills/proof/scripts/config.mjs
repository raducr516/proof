import { existsSync, lstatSync, mkdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { digest, read } from './files.mjs'
import { outside } from './state.mjs'

const options = {
  level:['standard','quick','deep'],
  pdf:['issues','always','manual'],
  evidence:['selected','issues','all']
}
const defaults = Object.fromEntries(Object.entries(options).map(([k,values])=>[k,values[0]]))

function validate(values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw Error('Invalid settings')
  for (const [k,v] of Object.entries(values))
    if (!Object.hasOwn(options,k) || !options[k].includes(v)) throw Error('Unknown preference: '+k)
  return values
}

export function config(args = [], overrides = {}) {
  const home = join(homedir(),'.proof')
  const project = digest(realpathSync('.'))+'.json'
  const [scope,...pairs] = args
  if (scope !== undefined && (!['global','project'].includes(scope) || !pairs.length))
    throw Error('Use config [global|project level=standard pdf=issues evidence=selected]')
  if (scope && !existsSync(home)) {
    if (!outside('.',homedir())) throw Error('Config must stay outside the project')
    mkdirSync(home,{mode:0o700})
  }
  if (existsSync(home) && (!lstatSync(home).isDirectory() || !outside('.',home)))
    throw Error('Unsafe config directory')
  const load = name => existsSync(join(home,name)) ? validate(read(home,name)) : {}
  const global = load('config.json')
  const local = load(project)
  if (scope) {
    const target = scope === 'global' ? global : local
    const values = Object.fromEntries(pairs.map(arg=> {
      const pair = arg.split('=')
      if (pair.length !== 2) throw Error('Expected key=value')
      return pair
    }))
    Object.assign(target,validate(values))
    const temp = join(home,randomUUID())
    writeFileSync(temp, JSON.stringify(target,null,2)+'\n',{flag:'wx',mode:0o600})
    renameSync(temp,join(home,scope === 'global' ? 'config.json' : project))
  }
  return {...defaults,...global,...local,...validate(overrides)}
}
