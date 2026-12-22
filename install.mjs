import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

function refuse(message) {
  console.error(message)
  process.exit(1)
}

const [agent,root] = process.argv.slice(2)
if (!['codex','claude'].includes(agent) || !root || process.argv.length!==4)
  refuse('Usage: node install.mjs codex|claude PROJECT')
// A mistyped path must not create a new folder that looks like an install.
if (!statSync(root,{throwIfNoEntry:false})?.isDirectory()) refuse('Project folder not found: '+resolve(root))
const parent = resolve(root, agent==='codex' ? '.agents' : '.claude','skills')
const dest = join(parent,'proof')
if (existsSync(dest)) refuse('Already installed, nothing changed: '+dest+'\nTo upgrade, move that folder out of the project and run this again.')
mkdirSync(parent,{recursive:true})
mkdirSync(dest)
cpSync(fileURLToPath(new URL('./skills/proof',import.meta.url)),dest,{recursive:true,force:false})
copyFileSync(new URL('./LICENSE',import.meta.url),join(dest,'LICENSE'))
if (agent==='claude') {
  const skill = join(dest,'SKILL.md')
  writeFileSync(skill,readFileSync(skill,'utf8').replace('name: proof\n','name: proof\ndisable-model-invocation: true\n'))
}
console.log(dest)
