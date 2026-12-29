// Standalone synthetic load check. No credentials, projects or existing
// session files are opened. The tools run needs about 846 MiB of free space.
import {mkdtempSync, openSync, closeSync, writeSync, rmSync, statSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import * as zlib from 'node:zlib'
import assert from 'node:assert/strict'
import {readRescueFile} from '../src/rescue-local.mjs'

const mode=process.argv[2]||'small'
if (!['small','tools','zstd'].includes(mode)) throw new Error('Choose small, tools or zstd')
const compressed=mode==='zstd'
if (compressed&&!zlib.zstdCompressSync) throw new Error('Use Node.js 24 for the Zstandard run.')
const MiB=1024**2
const count=compressed ? 832 : mode==='tools'?190000:2000
const width=compressed ? 32*MiB : mode==='tools'?Math.ceil(845*MiB/count):1024
const event=(message,type)=>JSON.stringify({type:'event_msg',payload:{type,message}})
const goal='Keep the original goal — 保留最初需求'
const end='Completed. This last line has no newline.'
const first=Buffer.from(event(goal,'user_message')+'\n')
const last=Buffer.from(event(end,'agent_message'))
const folder=mkdtempSync(join(tmpdir(),'keepmine-rescue-sample-'))
const file=join(folder,'test.jsonl'+(compressed?'.zst':''))

function generate() {
  const output=openSync(file,'wx',0o600)
  function send(data) {
    let offset=0
    while (offset<data.length) offset+=writeSync(output,data,offset)
  }
  try {
    const wrap=b=>compressed?zlib.zstdCompressSync(b):b
    const start='{"type":"response_item","payload":{"type":"function_call_output","output":"'
    const suffix='"}}\n'
    const line=Buffer.alloc(width,65)
    line.write(start,0)
    line.write(suffix,width-Buffer.byteLength(suffix))
    const batch=compressed?1:1000
    const part=wrap(compressed?line:Buffer.concat(Array(batch).fill(line)))
    send(wrap(first))
    for(let i=0;i<count;i+=batch) send(part)
    send(wrap(last))
  } finally { closeSync(output) }
}

try {
  generate()
  globalThis.gc?.()
  const t=performance.now()
  const log=await readRescueFile(file)
  const elapsed=performance.now()-t
  assert.equal(log.bytes,first.length+width*count+last.length)
  assert.equal(log.records,count+2)
  assert.equal(log.counts[compressed?'oversize':'filtered'],count)
  assert.deepEqual(log.messages,[{at:1,role:'request',text:goal},{at:count+2,role:'reply',text:end}])
  console.log(JSON.stringify({node:process.version,mode,inputBytes:statSync(file).size,decodedBytes:log.bytes,
    records:log.records,frames:compressed?count+2:0,retained:log.messages.length,elapsedMs:Math.round(elapsed),
    processPeakKiB:process.resourceUsage().maxRSS}))
} finally { rmSync(folder,{recursive:true,force:true}) }
