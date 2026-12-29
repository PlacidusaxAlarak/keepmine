import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { parseUsage, makeUsageReader, exampleUsageLog, usageManifest, peakObservation } from '../src/usage.mjs'
import { limits } from '../src/common.mjs'
import { readUsageFile } from '../src/local.mjs'

const encode=rows=>rows.map(r=>JSON.stringify(r)).join('\n')
const profile=(...rows)=>parseUsage(encode(rows))
const count=(input=4200,reads=3200,output=52,writes=400,reason=13)=>({
  input_tokens:input,cached_input_tokens:reads,cache_write_input_tokens:writes,
  output_tokens:output,reasoning_output_tokens:reason,total_tokens:input+output
})
const mark=(id,usage=count())=>({type:'token_usage_record',payload:{response_id:id,usage}})
const snapshot=(total,last=total,rate_limits={})=>({type:'event_msg',payload:{
  type:'token_count',info:{total_token_usage:total,last_token_usage:last},rate_limits
}})
const message=(id,usage={},content=[])=>({
  type:'assistant',version:'2.1.347',message:{id,usage:{input_tokens:70,cache_creation_input_tokens:950,
    cache_read_input_tokens:1800,output_tokens:55,cache_creation:{ephemeral_5m_input_tokens:950},
    output_tokens_details:{thinking_tokens:8},...usage},content}
})
const call=(id,name,code='do not execute')=>({type:'response_item',payload:{type:'function_call',call_id:id,name,arguments:code}})
const result=(id,output)=>({type:'response_item',payload:{type:'function_call_output',call_id:id,output}})

test('Codex response counters take priority over snapshots and avoid counting reasoning and cache twice',()=>{
  const a=count(), total=count(8400,6400,104,800,26)
  const p=profile(mark('a'),snapshot(a),mark('a'),mark('b'),snapshot(total,a))
  assert.equal(p.method,'responses')
  assert.equal(p.notes.copies,1)
  assert.deepEqual(p.rows.map(r=>r.line),[1,4])
  assert.deepEqual([p.summary.input,p.summary.read,p.summary.write,p.summary.other,p.summary.output,p.summary.reasoning,
    p.summary.total,p.summary.cacheReadPercent],[8400,6400,800,2000,104,26,8504,76.19])
})
test('conflicting response IDs, missing IDs and inconsistent subsets fail closed',()=>{
  const p=profile(mark('a'),mark('a',count(4300)),mark('b'),mark('',count()),mark('c',count(80)),
    mark('d',count(99,5,3,0,9)),mark('e',{...count(),total_tokens:1}),mark('f',{...count(),input_tokens:'40'}))
  assert.equal(p.summary.total,4252)
  assert.equal(p.notes.invalid,5)
  assert.equal(p.notes.conflicts,1)
})
test('missing cache counters stay unknown rather than becoming zero',()=>{
  const p=profile(mark('a',{input_tokens:123,output_tokens:4}),mark('b'))
  assert.equal(p.summary.total,4379)
  for (const k of ['read','write','other','reasoning','medianOther','cacheReadPercent']) assert.equal(p.summary[k],null,k)
  assert.equal(p.rows[0].other,null)
  assert.equal(p.rows[1].other,1000)
})
test('legacy counters use growth across monotone observations and do not recount an old snapshot',()=>{
  const legacy=(n,out)=>snapshot(count(n,0,out,0,0))
  const p=profile(legacy(100,10),legacy(100,10),legacy(40,4),legacy(0,0),legacy(110,13))
  assert.equal(p.method,'intervals')
  assert.equal(p.notes.copies,1)
  assert.equal(p.notes.reset,2)
  assert.equal(p.summary.total,123)
  assert.deepEqual(p.rows.map(r=>r.input),[100,10])
})
test('a log that starts partway through a session does not attribute the whole history to one observation',()=>{
  const p=profile(snapshot(count(12000,5000,500,0,30),count(3000,1000,70,0,10)),
    snapshot(count(15000,6000,570,0,40)))
  assert.equal(p.notes.partial,1)
  assert.deepEqual([p.summary.input,p.summary.output,p.summary.read,p.summary.other],[6000,140,2000,4000])
  const m=profile(snapshot(count()),mark('x'))
  assert.equal(m.notes.earlierSnapshots,1)
  assert.equal(m.summary.observations,1)
})
test('Claude counts ordinary input, reads and writes once. A streamed message uses its final complete reading',()=>{
  const p=profile(message('1',{output_tokens:15}),message('1'),message('2'),message('3'),message('3'))
  assert.equal(p.method,'messages')
  assert.deepEqual(p.versions,['2.1.347'])
  assert.equal(p.notes.updates,1)
  assert.equal(p.notes.copies,1)
  assert.equal(p.rows[0].lastLine,2)
  assert.deepEqual([p.summary.input,p.summary.output,p.summary.read,p.summary.write,p.summary.total,p.summary.other,
    p.summary.reasoning],[8460,165,5400,2850,8625,3060,24])
  const invalid=profile(message('1',{cache_read_input_tokens:undefined}),message('2'))
  assert.equal(invalid.notes.invalid,1)
  assert.equal(invalid.summary.total,2875)
})
test('text tool sizes use UTF-8, not character counts, and do not alter token accounting',()=>{
  const p=profile(mark('a'),call('t','Bash'),result('t','你好🪁'),result('t','duplicate'),call('r','Read'),
    result('r',[{type:'text',text:'Z'},{type:'image',content:'skip'}]),mark('b'),result('last','end'))
  assert.equal(p.summary.total,8504)
  assert.equal(p.rows[0].beforeBytes,null)
  assert.equal(p.rows[1].beforeBytes,11)
  assert.equal(p.rows[1].beforeResults,2)
  assert.equal(p.summary.toolBytes,14)
  assert.equal(p.summary.medianToolBytes,3)
  assert.equal(p.summary.byTool[0].kind,'shell')
  assert.equal(p.summary.byTool[0].line,3)
  const q=profile(message('m',{},[{type:'tool_use',name:'Bash',id:'test'}]),
    {type:'user',message:{content:[{type:'tool_result',tool_use_id:'test',content:'你好'}]}},message('m2'))
  assert.equal(q.rows[1].beforeBytes,6)
  assert.equal(q.tools[0].kind,'shell')
})
test('profile and report never contain arbitrary names, identifiers, commands, paths, prompts or model strings',()=>{
  const x='PRIVATE_SENTINEL_39'
  let privateRoot
  const p=parseUsage(encode([
    {type:'session_meta',payload:{cwd:'/work/'+x,cli_version:x}},
    {type:'event_msg',payload:{type:'user_message',message:x}},
    call(x,x,x),result(x,x),{...mark(x),model:x},
    snapshot(count(),count(),{limit_id:'codex',primary:{window_minutes:300,used_percent:42,metadata:x}}),
    snapshot(count(),count(),{limit_id:'unknown',primary:{window_minutes:300,used_percent:81}})
  ]),{onRoot:dir=>{privateRoot=dir}})
  assert.equal(privateRoot,'/work/'+x)
  assert.doesNotMatch(JSON.stringify(p),/PRIVATE_SENTINEL|\/work\//)
  assert.deepEqual(p.windows,[{line:6,minutes:300,percent:42}])
  assert.equal(p.tools[0].kind,'other')
  assert.doesNotMatch(JSON.stringify(usageManifest([p])),/windows|minutes|PRIVATE_SENTINEL|\/work\//)
})
test('a log with only tool results exposes no invented token totals',()=>{
  const p=profile(call('t','exec_command'),result('t','1234'))
  assert.equal(p.method,'tools')
  assert.equal(p.summary.toolBytes,4)
  assert.equal(p.summary.input,null)
  assert.equal(p.summary.total,null)
  assert.equal(p.summary.cacheReadPercent,null)
  assert.throws(()=>profile({type:'user',message:{content:'text'}}),/noUsage/)
  assert.throws(()=>profile(mark('x'),message('y')),/mixedLog/)
})
test('streaming retains physical record numbers and never reads a truncated row as another record',()=>{
  const reader=makeUsageReader()
  reader.push('x'.repeat(limits.row))
  reader.push(encode([mark('not-a-record')])+'\n')
  reader.push('bad line\n\n')
  const good=JSON.stringify(mark('valid'))
  for (const c of good) reader.push(c)
  const p=reader.finish()
  assert.equal(p.summary.observations,1)
  assert.deepEqual([p.notes.large,p.notes.broken,p.rows[0].line],[1,1,4])
})
test('deterministic A/B fixture has a demonstrable input spike with the same output total',()=>{
  const a=parseUsage(exampleUsageLog()), b=parseUsage(exampleUsageLog(true))
  assert.equal(peakObservation(a.rows),5)
  assert.equal(a.rows[5].beforeBytes,82032)
  assert.equal(a.rows[5].other,29840)
  assert.equal(a.summary.output,b.summary.output)
  assert.equal(a.summary.input,186555)
  assert.equal(a.summary.medianOther,1350)
  assert.equal(usageManifest([a,b],true).example,true)
})
test('usage discovery accepts a matching log with no edits and does not open referenced project files',t=>{
  const home=realpathSync(mkdtempSync(join(tmpdir(),'keepmine-usage-')))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const root=join(home,'studio')
  const day=join(home,'.codex','sessions','2026','12','05')
  mkdirSync(root)
  mkdirSync(day,{recursive:true})
  const env={...process.env, HOME:home,USERPROFILE:home,CODEX_HOME:join(home,'.codex'),CLAUDE_CONFIG_DIR:join(home,'.claude')}
  const text=encode([{type:'session_meta',payload:{cwd:root}},mark('hidden')])
  const file=join(day,'rollout-me.jsonl')
  writeFileSync(file,text)
  writeFileSync(join(day,'rollout-other.jsonl'),encode([{type:'session_meta',payload:{cwd:root+'-other'}},mark('x',count(6400))]))
  const cli=(...argv)=>spawnSync(process.execPath,['bin/keepmine.mjs',...argv],{env,encoding:'utf8'})
  const result=cli('--usage','--latest','--root',root,'--json')
  assert.equal(result.status,0,result.stderr)
  assert.equal(JSON.parse(result.stdout).runs[0].summary.total,4252)
  assert.doesNotMatch(result.stdout,/hidden|keepmine-usage-|studio/)
  assert.deepEqual(readUsageFile(file),parseUsage(readFileSync(file,'utf8')))
  assert.equal(cli('--usage','--demo','--text').status,0)
  assert.equal(cli('--usage','--session',file,'--patch').status,1)
  assert.equal(cli('--usage','--session',file,'--compare',file,'--text').status,0)
  assert.equal(cli('--usage','--session',file,'--compare','examples/clients/claude-code.jsonl','--json').status,1)
  assert.equal(cli('--usage','--latest','--root',home,'--text').status,1)
})
