// Run in a fresh Node process for each measurement. Generates a scratch
// JSONL log with mostly irrelevant tool output and two edits at the end.
import { strict as assert } from 'node:assert'
import { openSync, writeSync, closeSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readSessionFile } from '../src/local.mjs'
const size = Number(process.argv[2] ?? 62)
assert(Number.isInteger(size) && size >= 1 && size <= 512, 'Choose an integer between 1 and 512 MiB.')
const folder = mkdtempSync(join(tmpdir(), 'keepmine-benchmark-'))
try {
  const file = join(folder,'synthetic.jsonl')
  const fixture = readFileSync(new URL('../examples/rollout-demo.jsonl',import.meta.url),'utf8')
  const event = JSON.stringify({type:'response_item',payload:{type:'function_call_output',output:'A'.repeat(8200)}})+'\n'
  const lines = Math.floor((1024*1024*size - fixture.length)/event.length)
  const fd = openSync(file,'w')
  try {
    for(let i=0;i<lines;i+=128) writeSync(fd,event.repeat(Math.min(128,lines-i)))
    writeSync(fd,fixture)
  } finally { closeSync(fd) }
  const start = performance.now()
  const session = readSessionFile(file)
  const elapsed = performance.now() - start
  assert.equal(session.turns.length,2)
  assert.equal(session.turns[0].edits[0].path,'scene.json')
  assert.equal(session.turns[0].edits[0].line,lines+4)
  const peakKiB = process.platform === 'linux'
    ? Number(readFileSync('/proc/self/status','utf8').match(/VmHWM:\s*(\d+)/)[1])
    : process.resourceUsage().maxRSS
  console.log(JSON.stringify({ bytes:statSync(file).size, turns:session.turns.length,
    parseMs:+elapsed.toFixed(1), peakMiB:+(peakKiB/1024).toFixed(1), node:process.version, platform:process.platform }))
} finally { rmSync(folder,{recursive:true,force:true}) }
