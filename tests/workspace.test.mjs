import { workspaceScenario } from '../src/scenario.mjs'
import { scratchGitEnv } from '../scripts/scratch-git.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync, execFileSync } from 'node:child_process'

const cli=resolve('bin/keepmine.mjs')
const execute=(root,args,env=process.env)=>spawnSync(process.execPath,[cli,...args],{cwd:root,encoding:'utf8',env})
const completed=(turn_id,id,changes)=>({type:'event_msg',payload:{type:'item_completed',turn_id,
  item:{type:'FileChange',status:'completed',id,changes}}})
const meta=root=>({type:'session_meta',payload:{cwd:root}})
const lines=rows=>rows.map(r=>JSON.stringify(r)).join('\n')
const old='const theme = "coast"\n', ai='const theme = "dusk"\n'
const edit={type:'update',unified_diff:'@@ -3,3 +3,3 @@\n // palette\n-'+old+'+'+ai+' // next setting\n'}

function temporary(t) {
  const base=realpathSync(mkdtempSync(join(tmpdir(),'keepmine-multi-')))
  t.after(()=>rmSync(base,{recursive:true,force:true}))
  const root=join(base,'studio')
  mkdirSync(root)
  return {base,root}
}

test('one parent, three independent Git repositories, fourteen edits, one later conflict',t=>{
  const {base,root}=temporary(t)
  const env={...scratchGitEnv(base),GIT_CEILING_DIRECTORIES:base}
  const git=(cwd,args,input)=>execFileSync('git',['-c','core.autocrlf=false',...args],{cwd,env,input,encoding:'utf8'})
  const {repos:groups,staged,files,expected,log:scenario}=workspaceScenario(root.replaceAll('\\','/'))
  for(const name of groups) git(root,['init','-q','--template=',name])
  for (const [name,content] of staged) {
    const file=join(root,name)
    mkdirSync(dirname(file),{recursive:true})
    writeFileSync(file,content)
  }
  const indexes=groups.map(repo=>{
    git(join(root,repo),['add','--all'])
    return git(join(root,repo),['ls-files','--stage'])
  })
  for (const [name,content] of files) writeFileSync(join(root,name),content)
  writeFileSync(join(root,'client','notes.md'),'unrelated\n')
  const log=join(base,'test.jsonl')
  writeFileSync(log,scenario)
  const args=['--session',log,'--turn','1']
  const narrow=execute(root,[...args,'--only','./server/src/index.ts','--json'],env)
  assert.equal(narrow.status,0,narrow.stderr)
  assert.deepEqual(JSON.parse(narrow.stdout).files.map(f=>f.path),['server/src/index.ts'])
  assert.equal(JSON.parse(narrow.stdout).scope,'one-path')
  assert.equal(execute(root,[...args,'--only','index.ts','--list'],env).status,1)
  for(const bad of ['../client/a','.git/config','/server/src/index.ts','.env','client/**/*.ts'])
    assert.equal(execute(root,[...args,'--only',bad,'--json'],env).status,1)
  const one=execute(root,[...args,'--only','client/src/index.ts','--patch'],env)
  assert.equal(one.status,0,one.stderr)
  assert.equal((one.stdout.match(/^diff --git /gm)||[]).length,1)
  assert.doesNotMatch(one.stdout,/server|packages/)
  const full=execute(root,[...args,'--patch'],env)
  assert.equal(full.status,2,full.stderr)
  assert.match(full.stderr,/13 file\(s\).*1 held/)
  assert.equal((full.stdout.match(/^diff --git /gm)||[]).length,13)
  assert.doesNotMatch(full.stdout,/handpicked|theme-13|notes.md/)
  for(const [name,content] of files) assert.equal(readFileSync(join(root,name),'utf8'),content)
  // Only the test harness writes, inside this disposable parent directory.
  git(root,['apply','--check','-'],full.stdout)
  git(root,['apply','-'],full.stdout)
  for(const [name,content] of expected) assert.equal(readFileSync(join(root,name),'utf8'),content)
  for (const [i,repo] of groups.entries()) assert.equal(git(join(root,repo),['ls-files','--stage']),indexes[i])
  assert.equal(readFileSync(join(root,'client','notes.md'),'utf8'),'unrelated\n')
})

test('automatic discovery can target the newest session mentioning an exact path',t=>{
  const {base,root}=temporary(t)
  const day=join(base,'.codex','sessions','2026','12','29')
  mkdirSync(day,{recursive:true})
  const env={...process.env,HOME:base,USERPROFILE:base,CODEX_HOME:join(base,'.codex'),CLAUDE_CONFIG_DIR:join(base,'.claude')}
  writeFileSync(join(day,'rollout-old.jsonl'),lines([meta(root),completed('one','a',{'left/app.ts':edit,'right/app.ts':edit})]))
  writeFileSync(join(day,'rollout-current.jsonl'),lines([meta(root),completed('two','b',{'other/app.ts':edit})]))
  for (const source of ['--latest','--recent']) {
    const result=execute(root,[source,'--only','right/app.ts','--list'],env)
    assert.equal(result.status,0,result.stderr)
    assert.match(result.stdout,/right\/app.ts/)
    assert.doesNotMatch(result.stdout,/left|other/)
  }
})
