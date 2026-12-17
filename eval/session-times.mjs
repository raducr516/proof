// Summarize evaluation sessions recorded by eval/run-session.sh.
//
// usage: node eval/session-times.mjs [--steps] SESSION_DIR...
//        node eval/session-times.mjs --final SESSION_DIR   (print the final message)
//
// Per session: wall time, time inside tool calls (overlaps counted once), the
// rest of the wall time (model and agent overhead between tool calls), tool
// calls, Proof runs started, repair rounds, output tokens and the verdict from
// the engine's report.json. --steps also lists every tool call with the gap
// before it, its duration and a short label.
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const read = (dir, name) => existsSync(join(dir,name)) ? readFileSync(join(dir,name),'utf8') : ''
const short = value => String(value ?? '').replace(/\s+/g,' ').slice(0,90)

function events(dir) {
  return read(dir,'transcript.jsonl').split('\n').filter(Boolean).flatMap(line => {
    const tab = line.indexOf('\t')
    try { return [{t:Number(line.slice(0,tab)), e:JSON.parse(line.slice(tab+1))}] } catch { return [] }
  })
}

// Tool calls as {id, label, start, end, text}, plus totals, for either agent.
function parse(list) {
  const calls = new Map(), session = {tokens:0, final:''}
  const call = (id, t, label) => calls.has(id) || calls.set(id,{id,label,start:t,end:t,text:''})
  for (const {t, e} of list) {
    if (e.type === 'assistant') {
      for (const c of e.message?.content ?? [])
        if (c.type === 'tool_use') call(c.id, t, c.name+' '+short(c.input?.command ?? c.input?.url ?? JSON.stringify(c.input)))
    } else if (e.type === 'user') {
      for (const c of e.message?.content ?? []) {
        if (c.type !== 'tool_result' || !calls.has(c.tool_use_id)) continue
        const item = calls.get(c.tool_use_id)
        item.end = t
        item.text = typeof c.content === 'string' ? c.content : (c.content ?? []).map(x=>x.text ?? '').join('\n')
      }
    } else if (e.type === 'result') {
      session.tokens = e.usage?.output_tokens ?? 0
      session.final = e.result ?? ''
    } else if (e.type === 'item.started' || e.type === 'item.completed') {
      const item = e.item ?? {}
      if (item.type === 'agent_message') { if (e.type === 'item.completed') session.final = item.text ?? ''; continue }
      if (['reasoning','todo_list','error'].includes(item.type)) continue
      call(item.id, t, item.type+' '+short(item.command ?? (item.server ? item.server+'.'+item.tool : '') ?? ''))
      if (e.type === 'item.completed') {
        const entry = calls.get(item.id)
        entry.end = t
        entry.text = item.aggregated_output ?? JSON.stringify(item.result ?? '')
      }
    } else if (e.type === 'turn.completed') {
      session.tokens += e.usage?.output_tokens ?? 0
    }
  }
  return {calls:[...calls.values()].sort((a,b)=>a.start-b.start), ...session}
}

function summarize(dir) {
  const started = Number(read(dir,'started_ms')), finished = Number(read(dir,'finished_ms'))
  const {calls, tokens} = parse(events(dir))
  let busy = 0, until = -Infinity
  for (const {start, end} of calls) {
    if (end > until) busy += end - Math.max(start, until)
    until = Math.max(until, end)
  }
  const wall = finished - started
  let report
  try { report = JSON.parse(read(dir,'report.json')) } catch {}
  return {
    session: basename(dir),
    wall_s: (wall/1000).toFixed(0),
    tools_s: (busy/1000).toFixed(0),
    model_s: ((wall-busy)/1000).toFixed(0),
    calls: calls.length,
    runs: calls.filter(c=>/"controls"\s*:\s*\[/.test(c.text)).length,
    repairs: calls.filter(c=>/"sealed"\s*:\s*false/.test(c.text)).length,
    out_tokens: tokens,
    verdict: report?.status ?? '-',
    exit: read(dir,'exit_code').trim() || '-',
    steps: calls.map((c,i) => ({at:c.start-started, gap:c.start-(i ? Math.max(...calls.slice(0,i).map(x=>x.end)) : started),
      took:c.end-c.start, label:c.label}))
  }
}

const args = process.argv.slice(2)
if (args[0] === '--final') {
  process.stdout.write(parse(events(args[1])).final + '\n')
} else {
  const steps = args[0] === '--steps' && args.shift()
  const rows = args.map(summarize)
  const columns = ['session','wall_s','tools_s','model_s','calls','runs','repairs','out_tokens','verdict','exit']
  const width = columns.map(c => Math.max(c.length, ...rows.map(r=>String(r[c]).length)))
  const line = values => values.map((v,i)=>String(v).padEnd(width[i])).join('  ').trimEnd()
  console.log(line(columns))
  for (const row of rows) {
    console.log(line(columns.map(c=>row[c])))
    if (steps) for (const s of row.steps)
      console.log(`    +${(s.at/1000).toFixed(1)}s  gap ${(s.gap/1000).toFixed(1)}s  took ${(s.took/1000).toFixed(1)}s  ${s.label}`)
  }
}
