// Prefix each line from stdin with its arrival time in epoch milliseconds and
// a tab, so session-times.mjs can see where a session spends its time.
import { createInterface } from 'node:readline'

for await (const line of createInterface({input:process.stdin, crlfDelay:Infinity}))
  process.stdout.write(Date.now() + '\t' + line + '\n')
