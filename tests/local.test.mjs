import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, symlinkSync, linkSync, mkdirSync, rmSync, readdirSync, realpathSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { serveOnce, embed, loadWorkspace, projectFile } from '../src/local.mjs'
import { parseSession } from '../src/parse.mjs'
import { planTurn } from '../src/engine.mjs'
import { reviewZip, zipEntries } from '../src/archive.mjs'

function sandbox(t) {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(),'keepmine-')))
  t.after(() => rmSync(tmp,{recursive:true,force:true}))
  const root = join(tmp,'work')
  mkdirSync(root)
  return { tmp,root }
}
const cli = (...args) => spawnSync(process.execPath,['bin/keepmine.mjs',...args],{encoding:'utf8'})
const sample = readFileSync('examples/rollout-demo.jsonl','utf8')
const scene = readFileSync('examples/coast/scene.json','utf8')

test('a patch can be generated without modifying or creating project files', t => {
  const { tmp,root } = sandbox(t)
  const log = join(tmp,'session.jsonl'), path = join(root,'scene.json')
  writeFileSync(log,sample); writeFileSync(path,scene)
  const args = ['--session',log,'--root',root,'--turn','1']
  assert.equal(cli(...args,'--patch').status,1)
  const result = cli(...args,'--remap','--patch')
  assert.equal(result.status,0,result.stderr)
  assert.match(result.stdout,/\+    "aurora": true/)
  assert.doesNotMatch(result.stdout,/lighthouse/)
  assert.equal(readFileSync(path,'utf8'),scene)
  assert.deepEqual(readdirSync(root),['scene.json'])
})
test('CLI reports partial output on conflict with exit code 2', t => {
  const { root } = sandbox(t)
  writeFileSync(join(root,'scene.json'),readFileSync('examples/overlap/scene.json'))
  const res = cli('--session','examples/rollout-demo.jsonl','--root',root,'--turn','1','--remap','--patch')
  assert.equal(res.status,2)
  assert.match(res.stdout,/\+    "aurora": true/)
  assert.doesNotMatch(res.stdout,/\+    "stars": 320/)
  assert.match(res.stderr,/1 held/)
})
test('JSON receipt omits the prompt and code', () => {
  const r = cli('--demo','--json')
  assert.equal(JSON.parse(r.stdout).files[0].path,'scene.json')
  assert.doesNotMatch(r.stdout,/aurora|Simplify|\/demo\/|lighthouse/)
})
test('CLI shows help by default, requires explicit source and validates turn', () => {
  assert.match(cli().stdout,/--latest/)
  assert.equal(cli('--latest','--session','bad').status,1)
  assert.equal(cli('--demo','--turn','3','--list','--json').status,1)
  assert.equal(cli('--demo','--turn','0','--json').status,1)
})
test('discovery skips a newer log for another folder', t => {
  const { tmp,root } = sandbox(t)
  const home = join(tmp,'codex'), day = join(home,'sessions','2026','12','01')
  mkdirSync(day,{recursive:true})
  writeFileSync(join(root,'scene.json'),scene)
  const here = root.replaceAll('\\','/')
  writeFileSync(join(day,'rollout-a.jsonl'),sample.replaceAll('/demo/coast',here))
  writeFileSync(join(day,'rollout-b.jsonl'),sample.replaceAll('/demo/coast',here+'-other'))
  const r = spawnSync(process.execPath,['bin/keepmine.mjs','--latest','--root',root,'--turn','1','--json'],{
    encoding:'utf8',env:{...process.env,CODEX_HOME:home,CLAUDE_CONFIG_DIR:join(tmp,'claude')}
  })
  assert.equal(r.status,0,r.stderr)
  assert.equal(JSON.parse(r.stdout).files[0].action,'edit')
})
test('symlinks, hard links and private inputs are never treated as missing', {skip:process.platform==='win32'}, t => {
  const { tmp,root } = sandbox(t)
  const external = join(tmp,'external')
  mkdirSync(external)
  const secret = join(external,'source')
  writeFileSync(secret,'abc')
  symlinkSync(external,join(root,'via-dir'))
  symlinkSync(secret,join(root,'via-file'))
  linkSync(secret,join(root,'hard'))
  const names = ['via-dir/source','via-file','hard','.env','../external/source']
  for(const name of names)assert.throws(()=>projectFile(root,name))
  const s = { warnings:{},turns:[{ edits:names.map(path=>({path})) }] }
  const files = loadWorkspace(root,s)
  assert.equal(files.size,0)
  assert.equal(s.warnings.fileRead,5)
  assert.deepEqual(s.unreadable,names)
  assert.equal(projectFile(root,'sub/new.txt'),null)
})
test('a binary or unreadable path is identified in the CLI and never treated as deleted', t => {
  const {tmp,root}=sandbox(t)
  const changes={'gone.txt':{type:'delete',content:'earlier\n'},'should-stay.txt':{type:'delete',content:'old\n'}}
  const log=join(tmp,'turn.jsonl')
  writeFileSync(log,JSON.stringify({type:'event_msg',payload:{type:'patch_apply_end',success:true,changes}}))
  writeFileSync(join(root,'should-stay.txt'),Buffer.from([0xff]))
  const r=cli('--root',root,'--session',log,'--json')
  assert.equal(r.status,0,r.stderr)
  const receipt=JSON.parse(r.stdout)
  assert.equal(receipt.warnings.fileRead,1)
  assert.deepEqual(receipt.files.map(x=>x.action),['restore','unchanged'])
  assert.equal(receipt.files[1].blocks[0].state,'readFailed')
})
test('script-like filenames, prompts and file data cannot end the embedded JSON', () => {
  const marker = '<script id="local-data" type="application/json">null</script>'
  const bad = '</script><img onerror=alert(1) src=x> & $& $1 \u2028'
  const out = embed(marker,{root:'/sensitive/base',title:bad},new Map([['x',bad]]),1)
  assert.equal(out.match(/<\/script>/g).length,1)
  assert.ok(!out.includes('/sensitive/base') && !out.includes('<img'))
  assert.equal(JSON.parse(out.split('>')[1].split('<')[0]).files[0][1],bad)
})
test('local review blocks foreign origins and unknown URLs; expires after the first valid GET', async t => {
  const {server,url} = await serveOnce('review')
  t.after(()=>server.close())
  assert.equal(server.address().address,'127.0.0.1')
  assert.equal((await fetch(url+'x')).status,404)
  assert.equal((await fetch(url,{headers:{Origin:'https://example.invalid'}})).status,404)
  assert.equal((await fetch(url,{method:'POST'})).status,404)
  const response = await fetch(url)
  assert.match(response.headers.get('cache-control'),/no-store/)
  assert.equal(await response.text(),'review')
  assert.equal(server.listening,false)
})
test('ZIP reader checks names and round-trips the complete proposed file', async t => {
  assert.throws(()=>zipEntries([['../main','foo']]))
  assert.throws(()=>zipEntries([['A','foo'],['a','foo']]))
  const s=parseSession(sample)
  const plan=planTurn(s.turns[0],new Map([['scene.json',scene]]))
  const zip=await reviewZip(s,s.turns[0],plan)
  const data=Buffer.from(await zip.arrayBuffer())
  const entries=new Map()
  let p=0
  while (data.readUInt32LE(p)===0x04034b50) {
    assert.equal(data.readUInt16LE(p+8),0)
    const len=data.readUInt32LE(p+18), nameLen=data.readUInt16LE(p+26)
    const name=data.subarray(p+30,p+30+nameLen).toString()
    p+=30+nameLen+data.readUInt16LE(p+28)
    entries.set(name,data.subarray(p,p+len).toString())
    p+=len
  }
  assert.equal(data.readUInt32LE(p),0x02014b50)
  assert.equal(data.readUInt32LE(data.length-22),0x06054b50)
  assert.equal(data.readUInt16LE(data.length-12),3)
  assert.equal(data.readUInt32LE(data.length-6),p)
  const v=JSON.parse(entries.get('files/scene.json'))
  assert.equal(v.sky.aurora,true)
  assert.equal(v.shore.lighthouse,true)
  assert.equal(v.sea.sailboat,true)
  assert.equal(entries.get('undo.patch'), plan.patch)
})
test('verify detects a changed file outside patch context, changed output and changed patch', async t => {
  const { reviewManifest }=await import('../src/archive.mjs')
  const { root,tmp }=sandbox(t)
  const session=parseSession(sample)
  const turn=session.turns[0]
  const plan=planTurn(turn,new Map([['scene.json',scene]]))
  const meta=await reviewManifest(session,turn,plan)
  mkdirSync(join(tmp,'files'))
  const path=join(root,'scene.json'), result=join(tmp,'files','scene.json'), manifest=join(tmp,'review.json')
  writeFileSync(manifest,JSON.stringify(meta))
  writeFileSync(path,scene)
  writeFileSync(result,plan.files[0].proposed)
  writeFileSync(join(tmp,'undo.patch'),plan.patch)
  const run=()=>cli('--verify',manifest,'--root',root)
  assert.equal(run().status,0)
  writeFileSync(path,scene.replace('"lighthouse": true','"lighthouse": false'))
  assert.match(run().stderr,/Current file changed/)
  writeFileSync(path,scene)
  writeFileSync(result,'replaced')
  assert.match(run().stderr,/Proposed file changed/)
  writeFileSync(result,plan.files[0].proposed)
  writeFileSync(join(tmp,'undo.patch'),plan.patch+'x')
  assert.match(run().stderr,/exported patch changed/)
})
test('verify refuses outside paths even in a malformed manifest',t=>{
  const { root,tmp }=sandbox(t)
  const path=join(tmp,'bad.json')
  writeFileSync(path,JSON.stringify({format:'keepmine/1',files:[{path:'../outside'}],patchSha256:'abc'}))
  assert.match(cli('--verify',path,'--root',root).stderr,/Invalid or ambiguous/)
})
test('CLI streams a multi-chunk UTF-8 log and keeps the original line numbers',async t=>{
  const {readSessionFile}=await import('../src/local.mjs')
  const {tmp}=sandbox(t)
  const log=join(tmp,'large.jsonl')
  const row=JSON.stringify({type:'response_item',payload:{type:'function_call_output',output:'🌙'.repeat(3811)}})
  writeFileSync(log,(row+'\n').repeat(40)+sample)
  const s=readSessionFile(log)
  assert.equal(s.turns[0].edits[0].line,44)
  assert.equal(s.turns[1].edits[0].line,48)
})

test('all five distributable client examples propose the same single edit by default',()=>{
  const example=realpathSync('examples/clients')
  const root=join(example,'workspace')
  const expected=new Set(['Codex','Claude Code','Gemini CLI','OpenCode'])
  const files=readdirSync(example).filter(f=>/\.jsonl?$/.test(f))
  assert.equal(files.length,5)
  const patches=new Set()
  for(const file of files) {
    const s=parseSession(readFileSync(join(example,file),'utf8'))
    expected.delete(s.source)
    assert.equal(s.root,'/demo/studio')
    assert.equal(s.turns.length,1)
    const p=planTurn(s.turns[0],loadWorkspace(root,s))
    assert.equal(p.files.find(f=>f.path==='sunset.txt').proposed,'a\nnight\nquiet\nz\nhand-added\n')
    assert.equal(p.files.find(f=>f.path==='star.txt').proposed,'firefly\n')
    assert.equal(p.changed,1)
    assert.equal(p.blocked,1)
    patches.add(p.patch)
  }
  assert.equal(patches.size,1)
  assert.equal(expected.size,0)
})
