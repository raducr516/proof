import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const [agent,root] = process.argv.slice(2)
if (!['codex','claude'].includes(agent) || !root || process.argv.length!==4)
  throw Error('Usage: node install.mjs codex|claude PROJECT')
const parent = resolve(root, agent==='codex' ? '.agents' : '.claude','skills')
mkdirSync(parent,{recursive:true})
const dest = join(parent,'proof')
mkdirSync(dest)
cpSync(fileURLToPath(new URL('./skills/proof',import.meta.url)),dest,{recursive:true,force:false})
copyFileSync(new URL('./LICENSE',import.meta.url),join(dest,'LICENSE'))
if (agent==='claude') {
  const skill = join(dest,'SKILL.md')
  writeFileSync(skill,readFileSync(skill,'utf8').replace('name: proof\n','name: proof\ndisable-model-invocation: true\n'))
}
console.log(dest)
