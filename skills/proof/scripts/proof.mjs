#!/usr/bin/env node
import { config } from './config.mjs'
import { checkCommand } from './capture.mjs'
import { checkExport, compare, directory, execute, finish, init, replay } from './run.mjs'

function flags(args, allowed) {
  if (args.some(arg=>!allowed.includes(arg)) || (args.includes('--pdf') && args.includes('--no-pdf')))
    throw Error('Invalid arguments. Use --help for usage.')
  return new Set(args)
}

async function main([command,...args]) {
  if (command==='--help') return {usage:[
    'proof config [global|project level=standard pdf=issues evidence=selected]',
    'proof init RUN [--no-git] [-- test command [args]]', 'proof exec RUN -- command [args]',
    'proof [replay] RUN [--md] [--html] [--pdf|--no-pdf]', 'proof diff BEFORE AFTER'
  ]}
  if (command==='config') return config(args)
  if (command==='diff') {
    if (args.length!==2) throw Error('Expected diff BEFORE AFTER')
    return compare(...args.map(path=>replay(directory(path))))
  }
  if (command==='init') {
    const dir = directory(args.shift())
    const split = args.indexOf('--')
    const argv = split < 0 ? [] : args.splice(split).slice(1)
    if (split >= 0) checkCommand(argv)
    const started = init(dir,flags(args,['--no-git']).has('--no-git'))
    if (split < 0) return started
    const suite = await execute(dir,argv)
    return {...started,suite,status:suite.status}
  }
  if (command==='exec') {
    const dir = directory(args.shift())
    if (args.shift()!=='--') throw Error('Expected exec RUN -- command [args]')
    return execute(dir,args)
  }
  const saved = command==='replay'
  const dir = directory(saved ? args.shift() : command)
  const options = flags(args,['--md','--html','--pdf','--no-pdf'])
  const report = saved ? replay(dir) : finish(dir)
  if (report.sealed === false) return report
  const {pdf:policy,evidence} = report.settings
  const pdf = options.has('--pdf') || (!saved && !options.has('--no-pdf') &&
    (policy==='always' || (policy==='issues' && report.status!=='PASS')))
  const md = options.has('--md'), html = options.has('--html')
  if (pdf || md || html) {
    checkExport(dir)
    try {
      const { writeReports } = await import('./reports.mjs')
      return {...report,...await writeReports(report,dir,{md,html,pdf,evidence})}
    } catch (error) {
      return {...report,files:[],warnings:['Export unavailable: '+error.message]}
    }
  }
  return report
}

try {
  const result = await main(process.argv.slice(2))
  console.log(JSON.stringify(result,null,2))
  process.exitCode = {PASS:0,FAIL:1,INCOMPLETE:2}[result.status] ?? 0
} catch (error) {
  console.log(JSON.stringify({status:'INCOMPLETE',reason:error.message,rows:[]},null,2))
  process.exitCode = 2
}
