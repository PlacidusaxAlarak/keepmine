import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { findTurns, indexTurns, localTime } from '../src/history.mjs'
import { embed } from '../src/local.mjs'

const stamp = '2026-12-02T14:42:00Z'
const turn = (number,title,paths,date=stamp) => ({
  number, title, stamp:date, edits:paths.map(path=>({path,after:'a secret code line'}))
})

test('search groups words across paths and request excerpts without indexing file content', () => {
  const rows=indexTurns([
    {source:'Gemini CLI',turns:[turn(1,'Set the sky',['demo.txt','sky/theme.ts','sky/theme.ts'])]},
    {source:'Codex',turns:[turn(3,'点亮灯塔',['docs/en.md'],'2026-12-02T16:00:00Z')]}
  ])
  assert.deepEqual(rows.map(r=>r.group),[1,0])
  assert.equal(findTurns(rows,'点亮 CODEX').count,1)
  assert.equal(findTurns(rows,'sky\\theme.TS GEMINI').results[0].file,1)
  assert.equal(findTurns(rows,'ＳＫＹ').count,1)
  assert.equal(findTurns(rows,'secret').count,0)
  assert.equal(findTurns(rows,localTime(stamp)).count,1)
  assert.equal(findTurns(rows,'',1).results.length,1)
  assert.equal(findTurns(rows,'',1).count,2)
  assert.equal(localTime('untrusted text'),'')
})

function sampleProject(t) {
  const home=realpathSync(mkdtempSync(join(tmpdir(),'keepmine-history-')))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const root=join(home,'studio')
  const day=join(home,'.codex','sessions','2026','12','29')
  const gemini=join(home,'.gemini')
  const data=join(gemini,'tmp','studio')
  for(const dir of [root,day,join(data,'chats')]) mkdirSync(dir,{recursive:true})
  const env={...process.env,HOME:home,USERPROFILE:home,CODEX_HOME:join(home,'.codex'),CLAUDE_CONFIG_DIR:join(home,'.claude')}
  const cli=(...args)=>spawnSync(process.execPath,['bin/keepmine.mjs','--root',root,...args],{env,encoding:'utf8'})
  function codex(i,dir=root) {
    const file=join(day,'rollout-'+i+'.jsonl')
    const text=readFileSync('examples/rollout-demo.jsonl','utf8')
      .replaceAll('/demo/coast',dir.replaceAll('\\','/')).replaceAll('scene.json','scene-'+i+'.json')
    writeFileSync(file,text)
    utimesSync(file,1730000000+i,1730000000+i)
  }
  function geminiLog(marker=root,key=root,meta=root) {
    writeFileSync(join(gemini,'projects.json'),JSON.stringify({projects:{[key]:'studio'}}))
    writeFileSync(join(data,'.project_root'),marker)
    const context='<session_context>\n- **Workspace Directories:**\n  - '+meta+'\n</session_context>'
    const rows=[{type:'user',content:[{text:context}]},{type:'user',content:[{text:'another request'}]},
      {type:'gemini',toolCalls:[{status:'success',name:'replace',id:'x',
        resultDisplay:{filePath:'scene.json',originalContent:'old',newContent:'changed'}}]}]
    writeFileSync(join(data,'chats','session-test.jsonl'),rows.map(x=>JSON.stringify(x)).join('\n'))
  }
  return {home,root,cli,codex,geminiLog}
}

test('recent session discovery is project scoped and excludes prompt text from the terminal list', t => {
  const {root,cli,codex,geminiLog}=sampleProject(t)
  codex(1); codex(2); codex(3,root+'-other')
  geminiLog()
  const r=cli('--recent','--list')
  assert.equal(r.status,0,r.stderr)
  assert.equal((r.stdout.match(/Session \d+ ·/g)||[]).length,3)
  assert.match(r.stdout,/Gemini CLI/)
  assert.match(r.stdout,/scene-1.json/)
  assert.doesNotMatch(r.stdout,/another request|Simplify|scene-3.json|lighthouse/)
  const latest=cli('--latest','--list')
  assert.equal(latest.status,0,latest.stderr)
  assert.match(latest.stdout,/scene-2.json/)
  assert.doesNotMatch(latest.stdout,/Gemini|scene-1.json/)
  for(const option of [['--turn','1'],['--json'],['--patch'],['--latest']])
    assert.equal(cli('--recent',...option).status,1)
})

test('Gemini registry, directory marker and transcript root must all match', t => {
  const {root,geminiLog,cli}=sampleProject(t)
  const other=root+'-private'
  for (const args of [[other],[root,other],[root,root,other]]) {
    geminiLog(...args)
    assert.equal(cli('--recent','--list').status,1)
  }
  geminiLog()
  assert.equal(cli('--recent','--list').status,0)
})

test('discovery limits results to the newest twelve matching sessions',t=>{
  const {codex,cli}=sampleProject(t)
  for (let i=1;i<=15;i++) codex(i)
  const r=cli('--recent','--list')
  assert.equal(r.status,0,r.stderr)
  assert.equal((r.stdout.match(/Session \d+ ·/g)||[]).length,12)
  assert.match(r.stdout,/scene-15.json/)
  assert.doesNotMatch(r.stdout,/scene-[123]\.json/)
  assert.match(r.stderr,/capped/)
})

test('secondary sessions are embedded without stored roots and file names of logs',()=>{
  const marker='<script id="local-data" type="application/json">null</script>'
  const sessions=[1,2].map(n=>({root:'private-root-'+n,label:'private-log-'+n,turns:[turn(1,'edit',['x'])]}))
  const output=embed(marker,sessions[0],new Map(),1,{sessions,unreadable:[],limited:false,skipped:0})
  assert.doesNotMatch(output,/private-root|private-log/)
  const body=JSON.parse(output.split('>')[1].split('<')[0])
  assert.equal(body.recent.others.length,1)
  assert.equal(body.session.root,'')
})
