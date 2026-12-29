import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, linkSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import * as zlib from 'node:zlib'
import { makeRescueReader, rescueDocument, rescueCopy, rescueExample, rescueLimits, rescuePicks, rescueSummary } from '../src/rescue.mjs'
import { readRescueFile } from '../src/rescue-local.mjs'

const pack = (...rows) => Buffer.from(rows.map(r=>JSON.stringify(r)).join('\n'))
const event = payload=>({type:'event_msg',payload})
const ask = message=>event({type:'user_message',message})
const answer = message=>event({type:'agent_message',message})
const completed = (type,text,props={})=>event({type:'item_completed',item:{type,...props,
  content:[{type:type==='AgentMessage'?'Text':'text',text}]}})
const privateMarker='private_test_SENTINEL'
const bytes=Buffer.concat([Buffer.from('\ufeff'),pack(ask('初めの指示 🚢')),Buffer.from('\r\n\0\0\0\n'),
  Buffer.from([0xff,10]),Buffer.from('{"bad":"incomplete"\n\t \n'),pack({type:'unknown',text:privateMarker},answer('Last line.'))])
function read(buffer,width=buffer.length) {
  const reader=makeRescueReader()
  for (let i=0;i<buffer.length;i+=width) reader.push(buffer.subarray(i,i+width))
  return reader.finish()
}
function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'keepmine-rescue-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return (name,content)=>{
    const path=join(dir,name)
    writeFileSync(path,content)
    return path
  }
}
test('byte offsets and record numbers survive invalid UTF-8, NULs, malformed JSON and no final newline',()=>{
  const log=read(bytes)
  assert.equal(log.records,7)
  assert.equal(log.bytes,bytes.length)
  assert.deepEqual(log.messages,[{at:1,role:'request',text:'初めの指示 🚢'},{at:7,role:'reply',text:'Last line.'}])
  assert.deepEqual(log.counts,{request:1,reply:1,malformed:1,encoding:1,blank:1,nul:1,oversize:0,longText:0,unknown:1,filtered:0})
  assert.deepEqual(log.bins,[1,2,2,2,0,0,1])
  assert.deepEqual(log.examples.map(m=>m.type),['nul','encoding','malformed','unknown'])
  const [nul,encoding,broken]=log.examples.map(m=>bytes.subarray(m.offset,m.offset+m.length))
  assert.deepEqual(nul,Buffer.from([0,0,0,10]))
  assert.deepEqual(encoding,Buffer.from([255,10]))
  assert.equal(broken.toString(),'{"bad":"incomplete"\n')
  for(const width of [1,2,3,4,5,9,15,27,33,68]) assert.deepEqual(read(bytes,width),log)
  assert.doesNotMatch(JSON.stringify(rescueSummary(log)),/SENTINEL|初め|Last line/)
})

test('never parse a suffix of an oversized line or treat a damaged record as two valid messages',()=>{
  const r=makeRescueReader()
  const fragment=Buffer.alloc(256*1024,32)
  for(let n=0;n<17;n++)r.push(fragment)
  r.push(pack(ask(privateMarker)))
  r.push(Buffer.from('\n'))
  r.push(pack(ask('visible')))
  r.push(Buffer.from('\n'))
  r.push(Buffer.alloc(rescueLimits.inputRow+1,32))
  const log=r.finish()
  assert.equal(log.counts.oversize,2)
  assert.equal(log.records,3)
  assert.equal(log.messages[0].at,2)
  assert.equal(log.examples[0].length,17*fragment.length+pack(ask(privateMarker)).length+1)
  assert.doesNotMatch(JSON.stringify(log),/SENTINEL/)
  assert.throws(()=>r.push(Buffer.alloc(1)),/invalidFile/)
})

test('Codex event text is separate from model inputs, internal fields, tools and duplicate completion summaries',()=>{
  const log=read(pack(
    {type:'session_meta',payload:{cwd:privateMarker,id:privateMarker}},
    {type:'response_item',payload:{role:'user',type:'message',content:[{type:'input_text',text:privateMarker}]}},
    {type:'response_item',payload:{role:'assistant',content:[{type:'output_text',text:privateMarker}]}},
    completed('UserMessage','real request'),
    completed('FileChange',privateMarker),
    completed('AgentMessage',privateMarker,{phase:'commentary'}),
    completed('AgentMessage','visible result',{phase:'final_answer'}),
    event({type:'task_complete',last_agent_message:privateMarker})
  ))
  assert.equal(log.source,'Codex')
  assert.deepEqual(log.messages.map(x=>x.text),['real request','visible result'])
  assert.doesNotMatch(JSON.stringify(log),/SENTINEL/)
})
test('Claude excludes internal records, tool results, thinking, machine messages and subagent rows',()=>{
  const message=(type,content,props={})=>({type,...props,message:{role:type,content}})
  const text={type:'text',text:privateMarker}
  const log=read(pack(
    message('user','Please finish.'),
    message('user',privateMarker,{isMeta:true}),
    message('user',privateMarker,{isCompactSummary:true}),
    message('user','<system-reminder>'+privateMarker),
    message('user',[text,{type:'tool_result',content:privateMarker}]),
    message('assistant',[text],{isSidechain:true}),
    message('assistant',[{type:'thinking',thinking:privateMarker},{type:'tool_use',input:text},{type:'text',text:'Finished.'}]),
    {type:'api-request-blob',message:{role:'user',content:[text]}}
  ))
  assert.equal(log.source,'Claude Code')
  assert.deepEqual(log.messages.map(m=>m.text),['Please finish.','Finished.'])
  assert.doesNotMatch(JSON.stringify(log),/SENTINEL/)
})
test('Gemini CLI and OpenCode extract only supported content and number document entries',()=>{
  const gemini=[{type:'user',content:[{text:'<session_context>\n'+privateMarker}]},
    {type:'user',content:[{text:'start'}]},
    {type:'user',content:[{functionResponse:{content:privateMarker}}]},
    {type:'gemini',content:'result',thoughts:[privateMarker]}]
  const a=read(pack({projectHash:privateMarker},...gemini))
  const b=rescueDocument(pack({projectHash:privateMarker,messages:gemini}))
  const c=rescueDocument(pack({info:{location:{directory:privateMarker}},messages:[
    {type:'user',text:'start'},{type:'assistant',content:[{type:'reasoning',text:privateMarker},
      {type:'tool',output:privateMarker},{type:'text',text:'result'}]}]}))
  const d=rescueDocument(pack({messages:[
    {info:{role:'user'},parts:[{type:'text',text:privateMarker,synthetic:true},{type:'text',text:'start'}]},
    {info:{role:'assistant'},parts:[{type:'text',text:'result'}]}]}))
  for (const r of [a,b,c,d]) {
    assert.deepEqual(r.messages.map(m=>m.text),['start','result'])
    assert.doesNotMatch(JSON.stringify(r),/SENTINEL/)
  }
  assert.equal(a.format,'lines')
  assert.equal(b.format,'document')
  assert.equal(c.source,'OpenCode')
  assert.match(rescueCopy(c,rescuePicks(c)),/entry 1/)
  assert.throws(()=>rescueDocument(Buffer.from('{"messages":[]}')),/rescueFormat/)
})
test('messages beyond the retention budget keep both ends and disclose omissions',()=>{
  const r=makeRescueReader()
  const n=rescueLimits.first+rescueLimits.last+90
  for(let i=1;i<=n;i++) r.push(Buffer.concat([pack(ask('Task '+i)),Buffer.from('\n')]))
  const log=r.finish()
  assert.equal(log.records,n)
  assert.equal(log.omitted,90)
  assert.equal(log.messages[63].at,64)
  assert.equal(log.messages[64].at,155)
  assert.equal(log.messages.at(-1).at,n)
  assert.deepEqual([...rescuePicks(log)],[1,n])
  assert.equal(log.bins.length,120)
  assert.equal(rescueCopy(log,new Set()),'')
  const exact=rescueCopy(log,new Set([1,n]))
  assert.match(exact,/Task 1\n/)
  assert.doesNotMatch(exact,/Task 155\n/)
  assert.match(rescueCopy(log,new Set([1]),true),/第 1 行/)
})
test('byte limits do not slice a text message in half and repeated gaps remain visible in the strip',()=>{
  const r=makeRescueReader()
  const tooLong='🟨'.repeat(65537)
  r.push(pack(ask(tooLong)))
  for(let i=0;i<100;i++)r.push(Buffer.from('\nnot JSON'))
  r.push(Buffer.concat([Buffer.from('\n'),pack(answer('ok'))]))
  const log=r.finish()
  assert.equal(log.counts.malformed,100)
  assert.equal(log.counts.longText,1)
  assert.equal(log.examples.length,13)
  assert.equal(log.bins[99],2)
  assert.deepEqual(log.messages,[{at:102,role:'reply',text:'ok'}])
})
test('copy visibly marks directional controls and only returns selected text',()=>{
  const log=read(pack(ask('message\u202e.txt'),answer('no'),ask('later'),answer('last')))
  const text=rescueCopy(log,rescuePicks(log))
  assert.match(text,/message⟦U\+202E⟧.txt/)
  assert.doesNotMatch(text,/\u202e|\nno\n/)
  assert.match(text,/later/)
  assert.equal(rescueExample().messages.length,6)
  assert.equal(rescueExample(true).counts.unknown,1)
  assert.throws(()=>read(pack(ask('hi'),{type:'user',message:{role:'user',content:'ok'}})),/mixedLog/)
  assert.throws(()=>read(pack({unexpected:true})),/rescueFormat/)
})
test('plain and multi-member gzip reads never modify the file; truncated gzip and hard links fail',async t=>{
  const write=fixture(t)
  const plain=write('case.jsonl',bytes)
  const zipped=Buffer.concat([zlib.gzipSync(bytes.subarray(0,5)),zlib.gzipSync(bytes.subarray(5))])
  const gz=write('case.jsonl.gz',zipped)
  assert.deepEqual(await readRescueFile(plain),read(bytes))
  assert.deepEqual(await readRescueFile(gz),{...read(bytes),compression:'gzip'})
  assert.deepEqual(readFileSync(gz),zipped)
  await assert.rejects(readRescueFile(write('bad.gz',zipped.subarray(0,-1))),/rescueCompression/)
  if (process.platform!=='win32') {
    symlinkSync(plain,plain+'.link')
    await assert.rejects(readRescueFile(plain+'.link'),/rescueFile/)
    linkSync(plain,plain+'.hard')
    await assert.rejects(readRescueFile(plain),/rescueFile/)
  }
})
test('Zstandard frames are bounded, joined byte-for-byte and checked for truncation',async t=>{
  const write=fixture(t)
  if (!zlib.zstdCompressSync) {
    await assert.rejects(readRescueFile(write('no.zst',bytes)),/rescueRuntime/)
    return
  }
  const a=zlib.zstdCompressSync(bytes.subarray(0,64)), b=zlib.zstdCompressSync(bytes.subarray(64))
  const skip=Buffer.from([0x50,0x2a,0x4d,0x18,3,0,0,0,99,99,99])
  const zipped=Buffer.concat([a,skip,b])
  const sample=write('multi.jsonl.zst',zipped)
  assert.deepEqual(await readRescueFile(sample),{...read(bytes),compression:'zstd'})
  assert.deepEqual(readFileSync(sample),zipped)
  for(const at of [1,3,a.length-1,a.length+8,zipped.length-2,zipped.length-1])
    await assert.rejects(readRescueFile(write('bad.zst',zipped.subarray(0,at))),/rescueCompression/)
  const magic=Buffer.from([0x28,0xb5,0x2f,0xfd])
  for(const [suffix,reason] of [[[8],/rescueCompression/],[[1,0,3],/rescueDictionary/],[[0,0xff],/rescueWindow/],
      [[32,0,7,0,0],/rescueCompression/]]) {
    await assert.rejects(readRescueFile(write('invalid.zst',Buffer.concat([magic,Buffer.from(suffix)]))),reason)
  }
})
test('rescue CLI only accepts one named source and returns fixed numeric metadata',t=>{
  const write=fixture(t)
  const input=write('secret-name.jsonl',bytes)
  const cli=(...args)=>spawnSync(process.execPath,['bin/keepmine.mjs','--rescue',...args],{encoding:'utf8'})
  for (const outcome of [cli('--session',input,'--json'),cli('--session',input,'--text')]) {
    assert.equal(outcome.status,0,outcome.stderr)
    assert.doesNotMatch(outcome.stdout,/SENTINEL|secret-name|初め|Last line/)
  }
  const compare=JSON.parse(cli('--session',input,'--json').stdout)
  assert.deepEqual(compare,{...rescueSummary(read(bytes)),example:false})
  const missing=cli('--session',input+'.missing','--json')
  assert.equal(missing.status,1)
  assert.doesNotMatch(missing.stdout+missing.stderr,/secret-name/)
  assert.equal(JSON.parse(cli('--json').stdout).example,true)
  for (const args of [['--session','-'],['--latest'],['--recent'],['--usage'],['--patch'],['--turn','1'],['--json','--text']])
    assert.equal(cli(...args).status,1)
})
