import { test } from 'node:test'
import assert from 'node:assert/strict'
import { safePath, relativePath, decodeText, displayText } from '../src/common.mjs'
import { parseSession } from '../src/parse.mjs'
import { planTurn } from '../src/engine.mjs'

const log = rows => rows.map(r => JSON.stringify(r)).join('\n')
const event = payload => ({ type: 'event_msg', payload })
const meta = { type: 'session_meta', payload: { cwd: '/app' } }
const edit = { type: 'update', unified_diff: '@@ -1,3 +1,3 @@\n 1\n-2\n+B\n 3\n' }
const done = (id, changes, status = 'completed') => event({ type: 'item_completed', turn_id: 'first',
  item: { id, type: 'FileChange', changes, status } })
test('Codex v2 and older patch_apply_end deduplicate on call id', () => {
  const changes = { '/app/src/x.ts': edit }
  const s = parseSession(log([meta, event({ type: 'task_started', turn_attribution: { turn_id: 'first' } }),
    event({ type: 'item_completed', item: { type: 'UserMessage', content: [{ text: 'one' }] }, turn_id: 'first' }),
    done('a', changes), event({ type: 'patch_apply_end', call_id: 'a', changes, success: true }),
    event({ type: 'task_started', turn_id: 'second' }), event({ type: 'user_message', message: 'two' }),
    event({ type: 'patch_apply_end', turn_id: 'second', call_id: 'b', success: true, changes: { 'src/x.ts': edit } })]))
  assert.equal(s.turns.length, 2)
  assert.equal(s.turns[0].edits.length, 1)
  assert.equal(s.turns[0].title, 'one')
  assert.equal(s.turns[1].title, 'two')
  assert.equal(s.turns[1].edits[0].path, 'src/x.ts')
  assert.equal(s.turns[1].edits[0].line, 8)
})
test('failed, rejected, incomplete, shell-only and moved edits never qualify', () => {
  const changes = { 'x.js': edit }
  const s = parseSession(log([meta, done('a', changes, 'failed'), done('b', changes, 'declined'),
    event({ type: 'patch_apply_begin', changes }),
    { type: 'response_item', payload: { type: 'custom_tool_call', name: 'apply_patch', input: 'fake', call_id: 'f' } },
    { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', arguments: 'echo x', call_id: 'e' } },
    done('z', { a: { ...edit, move_path: 'y' } })]))
  assert.deepEqual(s.warnings, { failed: 2, unconfirmed: 1, shell: 1, moved: 1 })
  assert.equal(s.turns.length, 0)
})
test('Codex recovery uses full stored deleted content; never resolves a basename collision', () => {
  const s = parseSession(log([meta, done('a', {
    'front/index.ts': { type: 'delete', content: 'site' }, 'back/index.ts': { type: 'delete', content: 'server' }
  })]))
  const p = planTurn(s.turns[0], new Map([['front/index.ts', null], ['back/index.ts', 'new']]))
  assert.equal(p.changed, 1)
  assert.equal(p.files[0].proposed, 'site')
  assert.equal(p.files[1].proposed, 'new')
})
test('a cut-off final record is visible but does not discard prior receipts', () => {
  const s = parseSession(log([meta, done('a', { a: edit })]) + '\n{"payload"')
  assert.equal(s.warnings.broken, 1)
  assert.equal(s.turns[0].edits.length, 1)
})
test('defend folder scope, hidden controls, reserved device names and credentials', () => {
  for (const path of ['x/../out', '/etc/passwd', 'x/\u202efile', 'c:/x', '.env.local', 'y//b',
    'aux.txt', '.git/hooks/z', '.ssh/known_hosts', 'folder/.npmrc', 'secret.pem', 'x. /bad', 'a\0b']) {
    assert.equal(safePath(path), false, path)
  }
  assert.equal(relativePath('C:\\App\\src\\index.ts', 'c:\\app'), 'src/index.ts')
  assert.equal(relativePath('/app-other/x', '/app'), null)
  assert.equal(relativePath('/app/../private', '/app'), null)
  assert.equal(relativePath('sub/a.txt', ''), 'sub/a.txt')
  const s = parseSession(log([meta, done('a', { '/etc/passwd': edit, '../x': edit, '.git/config': edit })]))
  assert.equal(s.warnings.unsafe, 3)
  assert.equal(s.turns.length, 0)
})
test('case or normalization collisions are blocked', () => {
  assert.throws(() => parseSession(log([meta, done('a', { 'a/c': edit, A: edit })])), /collision/)
  assert.throws(() => parseSession(log([meta, done('a', { 'part': edit, 'part/src': edit })])), /collision/)
  assert.throws(() => parseSession(log([meta, done('a', { a: edit, A: edit })])), /collision/)
  assert.throws(() => parseSession(log([meta, done('a', { 'ä': edit, 'a\u0308': edit })])), /collision/)
})
test('display controls are legible and ordinary text is unchanged', () => {
  assert.equal(displayText('\u001b[1m\u202eabc\rEND'), '⟦U+001B⟧[1m⟦U+202E⟧abc⟦U+000D⟧END')
  const text = 'a\tb\r\nمرحبا\ntext\n'
  assert.equal(displayText(text),text)
})
test('validate UTF-8 and preserve byte order mark', () => {
  const text = '\ufeff你好\r\n'
  assert.equal(decodeText(new TextEncoder().encode(text)), text)
  assert.throws(() => decodeText(new Uint8Array([0xff, 0xc0])))
  assert.throws(() => decodeText(new Uint8Array([0x00])))
})
const claude = (result, is_error = false, name = 'Edit') => log([
  { type: 'user', message: { content: 'fix it' }, cwd: '/app', promptId: 'a' },
  { type: 'assistant', message: { content: [{ type: 'tool_use', name, id: 'tool', input: { new_string: 'do not trust this' } }] } },
  { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'tool', is_error }] }, toolUseResult: result }
])
test('Claude uses actual output, not the proposal or substitution syntax', () => {
  const r = { filePath: '/app/x', originalFile: 'a\nb\n', oldString: 'b', newString: '$& + $1' }
  const s = parseSession(claude(r))
  assert.equal(s.turns[0].edits[0].after, 'a\n$& + $1\n')
  assert.equal(s.turns[0].edits[0].before, 'a\nb\n')
  assert.equal(parseSession(claude(r, true)).turns.length, 0)
  assert.equal(parseSession(claude({ ...r, staged: true })).turns.length, 0)
})
test('Claude null original on update is not evidence of creation', () => {
  const r = { filePath: '/app/x', type: 'update', content: 'test', originalFile: null }
  assert.equal(parseSession(claude(r, false, 'Write')).turns.length, 0)
  const created = parseSession(claude({ ...r, type: 'create' }, false, 'Write'))
  assert.equal(created.turns[0].edits[0].before, undefined)
  const result = planTurn(created.turns[0],new Map([['x','test']]),{remove:new Set(['1:0'])})
  assert.equal(result.files[0].actions[0].reason,'unverifiedAdd')
  assert.equal(result.patch,'')
})
test('Gemini accepts only successful structured file changes, including jsonl', () => {
  const details = { filePath: '/app/index', originalContent: 'one', newContent: 'two' }
  const messages = [{ type: 'user', id: 'u', content: [{ text: 'change it' }] },
    { type: 'gemini', toolCalls: ['cancelled', 'error', 'success'].map((status, i) =>
      ({ id: String(i), status, resultDisplay: details, name: 'replace' })) }]
  for (const text of [JSON.stringify({ messages }), log([{ projectHash: 'hash' }, ...messages])]) {
    const s = parseSession(text, { root: '/app' })
    assert.equal(s.turns[0].edits.length, 1)
    assert.equal(s.warnings.failed, 2)
    assert.equal(s.turns[0].edits[0].before, 'one')
  }
})
test('OpenCode exports: completed tool diff only, never session summary', () => {
  const tool = { type: 'tool', id: 'id', name: 'edit', state: { status: 'completed',
    metadata: { files: [{ file: '/app/x', patch: 'Index: x\n====\n--- x\n+++ x\n' + edit.unified_diff,
      status: 'modified' }] } } }
  const unrelated = { type: 'patch', files: ['/app/not-ours'] }
  const s = parseSession(JSON.stringify({ info: { location: { directory: '/app' } },
    messages: [{ type: 'user', text: 'hello' }, { type: 'assistant', content: [unrelated, tool] }] }))
  assert.equal(s.turns[0].edits.length, 1)
  assert.equal(s.turns[0].edits[0].path, 'x')
  assert.equal(s.turns[0].title, 'hello')
})
test('legacy OpenCode file diff', () => {
  const part = { type: 'tool', callID: 'abc', tool: 'edit', state: { status: 'completed',
    metadata: { filediff: { file: '/app/a', before: 'first', after: 'last' } } } }
  const s = parseSession(JSON.stringify({ info: { directory: '/app' },
    messages: [{ info: { role: 'assistant' }, parts: [part] }] }))
  assert.equal(s.turns[0].edits[0].after, 'last')
})
test('standard git diff is an explicit alternative to a provider receipt', () => {
  const s = parseSession('--- a/src/main.ts\n+++ b/src/main.ts\n' + edit.unified_diff)
  assert.equal(s.source, 'Git patch')
  assert.equal(s.turns[0].edits[0].path, 'src/main.ts')
})
test('unrecognized files are rejected', () => {
  assert.throws(() => parseSession('{"system":"nonsense"}'), /unknownFormat/)
})
test('three-version mode distinguishes an intentional empty file from a missing one',async()=>{
  const { compareVersions }=await import('../src/parse.mjs')
  const s=compareVersions('a','','x\n')
  const plan=planTurn(s.turns[0],new Map([['a','x\n']]))
  assert.equal(plan.files[0].proposed,'')
  assert.doesNotMatch(plan.patch,/deleted file mode/)
  assert.throws(()=>compareVersions('a','same','same'),/identical/)
  assert.throws(()=>compareVersions('../secret','1','2'),/unsafe/)
})
test('Gemini CLI context and functionResponse rows do not fabricate extra user turns', () => {
  const receipt = (n,key) => ({type:'gemini',toolCalls:[{id:n,name:'replace',status:'success',
    resultDisplay:{filePath:'/workspace/'+key,originalContent:'x\n',newContent:'y\n',isNewFile:false}}]})
  const rows=[
    {sessionId:'id',projectHash:'hash'},
    {type:'user',content:[{text:'<session_context>\n- **Workspace Directories:**\n  - /workspace\n- **Directory Structure:**\n</session_context>'}]},
    {type:'user',id:'u1',content:[{text:'Update two files'}]},
    receipt('r1','left.ts'),
    {type:'user',id:'return-1',content:[{functionResponse:{name:'replace',id:'r1'}}]},
    receipt('r2','right.ts'),
    {type:'user',id:'return-2',content:[{functionResponse:{name:'replace',id:'r2'}}]}
  ]
  const s=parseSession(log(rows))
  assert.equal(s.root,'/workspace')
  assert.equal(s.turns.length,1)
  assert.equal(s.turns[0].number,1)
  assert.equal(s.turns[0].title,'Update two files')
  assert.deepEqual(s.turns[0].edits.map(e=>e.path),['left.ts','right.ts'])
})
test('OpenCode 2.7.0 records locally completed tools with executed false',()=>{
  const part=(name,status='completed')=>({type:'tool',id:name,name:'edit',executed:false,state:{
    status,metadata:{files:[{file:name,status:'modified',patch:'Index: x\n====\n--- x\n+++ x\n'+edit.unified_diff}]}}})
  const s=parseSession(JSON.stringify({info:{location:{directory:'/workspace'}},messages:[
    {type:'user',text:'Change a'}, {type:'assistant',content:[part('a'),part('b','error'),part('c','running')]}]}))
  assert.deepEqual(s.turns[0].edits.map(e=>e.path),['a'])
  assert.equal(s.warnings.failed,2)
})
test('incremental reads preserve split Unicode, CRLF, empty lines and physical record numbers',async()=>{
  const {makeSessionReader}=await import('../src/parse.mjs')
  const reader=makeSessionReader()
  const full=log([meta,done('ok',{'ç/雪.txt':edit})]).replace('\n','\r\n\r\n')
  const bytes=new TextEncoder().encode(full)
  const decoder=new TextDecoder('utf-8',{fatal:true})
  for(const b of bytes) reader.push(decoder.decode(new Uint8Array([b]),{stream:true}))
  reader.push(decoder.decode())
  const session=reader.finish()
  assert.deepEqual(session,parseSession(full))
  assert.equal(session.turns[0].edits[0].line,3)
})
test('skip an oversized record, including the suffix that resembles an edit',async()=>{
  const {makeSessionReader}=await import('../src/parse.mjs')
  const reader=makeSessionReader()
  reader.push(JSON.stringify(meta)+'\n')
  reader.push(' '.repeat(4*1024*1024))
  reader.push('oops')
  reader.push(JSON.stringify(done('discard',{'hidden.txt':edit})))
  reader.push('\n'+JSON.stringify(done('ok',{'ok.txt':edit})))
  const session=reader.finish()
  assert.equal(session.warnings.large,1)
  assert.deepEqual(session.turns[0].edits.map(e=>e.path),['ok.txt'])
})

test('Codex add may be an overwrite and can never authorize deleting the path', () => {
  const changes = { 'star.txt': { type:'add', content:'firefly\n' } }
  for (const eventRow of [done('a', changes), event({type:'patch_apply_end',success:true,call_id:'b',changes})]) {
    const [turn] = parseSession(log([meta,eventRow])).turns
    const [edit] = turn.edits
    assert.equal(edit.before,undefined)
    assert.equal(edit.after,'firefly\n')
    for (const current of ['firefly\n','later\n',null,undefined]) {
      const result=planTurn(turn,new Map([['star.txt',current]]),{remove:new Set(['1:0'])})
      assert.equal(result.files[0].actions[0].reason,'unverifiedAdd')
      assert.equal(result.files[0].proposed,current)
      assert.equal(result.patch,'')
    }
  }
})

function runTool(extra={}) {
  return { type:'tool_use',sessionID:'ses_a',timestamp:1798537693283,
    part:{type:'tool',tool:'edit',id:'tool',sessionID:'ses_a',
      state:{ status:'completed',input:{path:'/studio/src/theme.js'},
        metadata:{metadata:{files:[{file:'src/theme.js',status:'modified',patch:edit.unified_diff}]}},...extra }} }
}
test('OpenCode run JSONL uses completed per-tool changes and derives a consistent root',()=>{
  const start={type:'step_start',sessionID:'ses_a',part:{type:'step-start'}}
  const s=parseSession(log([start,runTool(),runTool()]))
  assert.equal(s.source,'OpenCode')
  assert.equal(s.root,'/studio')
  assert.equal(s.turns[0].edits.length,1)
  assert.equal(s.turns[0].edits[0].line,2)
  assert.equal(s.turns[0].edits[0].path,'src/theme.js')
  assert.equal(planTurn(s.turns[0],new Map([['src/theme.js','1\nB\n3\n']])).files[0].proposed,'1\n2\n3\n')
  assert.equal(parseSession(log([runTool({status:'error'})])).turns.length,0)
  assert.equal(parseSession(log([runTool({input:{path:'/studio/other.js'}})])).turns.length,0)
  const partial=runTool()
  partial.part.state.metadata.metadata.truncated=true
  assert.equal(parseSession(log([partial])).turns.length,0)
})
test('OpenCode run streams never combine separate projects or runs',()=>{
  const done={type:'step_finish',sessionID:'ses_a',part:{reason:'stop'}}
  assert.throws(()=>parseSession(log([runTool(),done,runTool()])),/mixedLog/)
  assert.throws(()=>parseSession(log([runTool(),{...runTool(),sessionID:'ses_b'}])),/mixedLog/)
  assert.throws(()=>parseSession(log([runTool(),runTool({input:{path:'/other/src/theme.js'}})])),/mixedLog/)
})
test('existing empty files in OpenCode and Gemini remain present after undo',()=>{
  const run=runTool()
  run.part.state.metadata.metadata.files[0].patch='@@ -0,0 +1,1 @@\n+firefly\n'
  const gemini={type:'gemini',toolCalls:[{name:'write_file',id:'g',status:'success',
    resultDisplay:{filePath:'src/theme.js',isNewFile:false,originalContent:'',newContent:'firefly\n'}}]}
  for (const input of [run,gemini]) {
    const s=parseSession(log([input]))
    const p=planTurn(s.turns[0],new Map([['src/theme.js','firefly\n']]),{remove:new Set(['1:0'])})
    assert.equal(p.files[0].proposed,'')
    assert.doesNotMatch(p.patch,/deleted file mode/)
  }
})
