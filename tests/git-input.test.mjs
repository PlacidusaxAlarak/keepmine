import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync,readFileSync,writeFileSync,realpathSync,mkdirSync,rmSync } from 'node:fs'
import { join,dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { parseGitPatch } from '../src/unified.mjs'
import { planTurn } from '../src/engine.mjs'
import { parseSession } from '../src/parse.mjs'
import { scratchGitEnv } from '../scripts/scratch-git.mjs'

function repo(t) {
  const root=realpathSync(mkdtempSync(join(tmpdir(),'keepmine-input-')))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const env=scratchGitEnv(root)
  const git=(args,input)=>execFileSync('git',['-c','core.autocrlf=false','-c','core.whitespace=cr-at-eol',...args],{cwd:root,env,input,encoding:'utf8'})
  git(['init','-q','--template='])
  return {root,git}
}
const pipePatch=(input,...args)=>spawnSync(process.execPath,['bin/keepmine.mjs','--session','-',...args],{input,encoding:'utf8'})

test('Git-quoted Unicode names and spaces survive a real worktree round trip through stdin',t=>{
  const {root,git}=repo(t)
  const files=['中文 标题.txt','templates/日本語 🐳.ts','two b/regions/你好.md','文档/пример.txt','folder/name with spaces.txt']
  const before='开始\n原来\n结束\n',after='开始\n工具修改\n结束\n',append='手动保留\n'
  for(const path of files) {
    mkdirSync(dirname(join(root,path)),{recursive:true})
    writeFileSync(join(root,path),before)
  }
  git(['add','--all'])
  const index=git(['ls-files','-s'])
  for(const path of files) writeFileSync(join(root,path),after)
  const diff=git(['-c','core.quotePath=true','diff','--no-color','--no-ext-diff','--no-textconv'])
  const raw=git(['-c','core.quotePath=false','diff','--no-color','--no-ext-diff','--no-textconv'])
  assert.match(diff,/\\[23][0-7]{2}/)
  assert.deepEqual(parseGitPatch(diff),parseGitPatch(raw))
  assert.deepEqual(parseGitPatch(diff).map(e=>e.path).sort(),files.slice().sort())
  for(const path of files) writeFileSync(join(root,path),after+append)
  const result=pipePatch(diff,'--root',root,'--patch')
  assert.equal(result.status,0,result.stderr)
  for(const path of files) assert.equal(readFileSync(join(root,path),'utf8'),after+append)
  git(['apply','--check','-'],result.stdout)
  git(['apply','-'],result.stdout)
  for(const path of files) assert.equal(readFileSync(join(root,path),'utf8'),before+append)
  assert.equal(git(['ls-files','-s']),index)
})

test('conflicting headers, quoted traversal, unsupported escape sequences and invalid UTF-8 are rejected',()=>{
  const body='@@ -1 +1 @@\n-old\n+new\n'
  const bad=['../../x','safe/../file','foo\\057bar','abc\\377','a\\tname','a\\nname',
    'bad\\342\\200\\256.txt','.git/config','file\\000','x\\\\"y','x\\\\y']
  for(const path of bad) {
    const input='--- "a/'+path+'"\n+++ "b/'+path+'"\n'+body
    assert.throws(()=>parseGitPatch(input),undefined,path)
  }
  assert.throws(()=>parseGitPatch('diff --git a/x b/x\n--- a/y\n+++ b/y\n'+body))
  assert.throws(()=>parseGitPatch('diff --git a/y b/y\nnew file mode 100644\n--- a/y\n+++ b/y\n'+body))
})
test('empty Git file additions and deletions require an explicit empty blob index',t=>{
  const {root,git}=repo(t)
  writeFileSync(join(root,'空 文件.txt'),'')
  git(['add','--all'])
  for (const args of [[],['--full-index']]) {
    const patch=git(['-c','core.quotePath=true','diff','--cached',...args])
    assert.deepEqual(parseGitPatch(patch),[{path:'空 文件.txt',before:null,after:''}])
    const [turn]=parseSession(patch).turns
    const plan=planTurn(turn,new Map([['空 文件.txt','']]))
    assert.equal(plan.files[0].actions[0].reason,'held')
    assert.equal(plan.patch,'')
  }
  rmSync(join(root,'空 文件.txt'))
  assert.deepEqual(parseGitPatch(git(['diff'])),[{path:'空 文件.txt',before:'',after:null}])
  const header='diff --git a/empty b/empty\ndeleted file mode 100644\n'
  assert.deepEqual(parseGitPatch(header+'index 473a0f4..0000000\n'),[{path:'empty',before:'',after:null}])
  for(const tail of ['','index 80ae7da..0000000\n','index 0000000..e69de29\n'])
    assert.throws(()=>parseGitPatch(header+tail))
})
test('stdin accepts only a bounded UTF-8 Git patch and never treats JSON as a session',()=>{
  const body='--- a/x\n+++ b/x\n@@ -1 +1 @@\n-early\n+late\n'
  assert.equal(pipePatch(body,'--list').status,0)
  for (const invalid of ['',Buffer.from([0xff]),'{"type":"session_meta"}\n',Buffer.alloc(4194305,0x20)])
    assert.equal(pipePatch(invalid,'--list').status,1)
  assert.equal(pipePatch(body,'--remap','--list').status,1)
})

test('full Git IDs recover an otherwise unanchored empty result. A later replacement still wins',async t=>{
  const {root,git}=repo(t)
  const {prepareGitEvidence}=await import('../src/git-evidence.mjs')
  const before='first\r\nlast\r\n'
  writeFileSync(join(root,'test.txt'),before)
  git(['add','--all'])
  writeFileSync(join(root,'test.txt'),'')
  const partial=git(['diff','--abbrev=7'])
  const complete=git(['diff','--full-index'])
  assert.equal(pipePatch(partial,'--root',root,'--patch').status,2)
  const full=pipePatch(complete,'--root',root,'--patch')
  assert.equal(full.status,0,full.stderr)
  git(['apply','--check','-'],full.stdout)
  const p=parseSession(complete)
  const files=new Map([['test.txt','']])
  await prepareGitEvidence(p,files)
  const edit=p.turns[0].edits[0]
  assert.equal(edit.indexStatus,'matched')
  assert.equal(planTurn(p.turns[0],files).files[0].proposed,before)
  files.set('test.txt','manual replacement')
  await prepareGitEvidence(p,files)
  assert.equal(edit.indexStatus,'wholeDiff')
  assert.equal(edit.before,before)
  assert.equal(edit.after,'')
  assert.equal(planTurn(p.turns[0],files).files[0].actions[0].reason,'overlap')
  assert.equal(planTurn(p.turns[0],files).patch,'')
  files.set('test.txt',before)
  await prepareGitEvidence(p,files)
  assert.equal(edit.indexStatus,'already')
  git(['apply','-'],full.stdout)
  assert.equal(readFileSync(join(root,'test.txt'),'utf8'),before)
})

test('both object IDs must agree before trusting recorded line positions',async t=>{
  const {root,git}=repo(t)
  const {prepareGitEvidence}=await import('../src/git-evidence.mjs')
  const before='left\nold\nright\n',after='left\nnew\nright\n'
  writeFileSync(join(root,'check.txt'),before)
  git(['add','--all'])
  writeFileSync(join(root,'check.txt'),after)
  const patch=git(['diff','--full-index'])
  for (const bad of [patch.replace('-old','-different'),patch.replace(' left\n',' bogus\n'),
      patch.replace('@@ -1,3','@@ -2,3')]) {
    const session=parseSession(bad)
    const files=new Map([['check.txt',after]])
    await prepareGitEvidence(session,files)
    const plan=planTurn(session.turns[0],files)
    assert.equal(plan.files[0].actions[0].reason,'inconsistentGit')
    assert.equal(plan.patch,'')
    const result=pipePatch(bad,'--root',root,'--json')
    assert.equal(result.status,0,result.stderr)
    assert.equal(JSON.parse(result.stdout).files[0].gitObjects,'inconsistent')
  }
  const later=after+'my own addition\n'
  const session=parseSession(patch)
  const files=new Map([['check.txt',later]])
  await prepareGitEvidence(session,files)
  const plan=planTurn(session.turns[0],files)
  assert.equal(plan.files[0].edits[0].indexStatus,'wholeDiff')
  assert.equal(plan.files[0].proposed,before+'my own addition\n')
  writeFileSync(join(root,'check.txt'),later)
  const json=pipePatch(patch,'--root',root,'--json')
  const receipt=JSON.parse(json.stdout).files[0]
  assert.equal(receipt.gitObjects,'wholeDiff')
  assert.equal(receipt.blocks[0].nearby,true)
  assert.doesNotMatch(json.stdout,/my own addition|left|right/)
  const plain=pipePatch(patch,'--root',root,'--patch')
  assert.match(plain.stderr,/1 selected change\(s\) near later edits/)
  assert.equal(plain.status,0)
  git(['apply','--check','-'],plain.stdout)
  git(['apply','-'],plain.stdout)
  assert.equal(readFileSync(join(root,'check.txt'),'utf8'),before+'my own addition\n')
})

test('whole-file Git context supplies a three-way base only after both versions match',async t=>{
  const {root,git}=repo(t)
  const {prepareGitEvidence}=await import('../src/git-evidence.mjs')
  const block='start\nrepeat\nend\n'
  const before=block.repeat(15)+'start\nold\nend\n'+block.repeat(20)
  const after=before.replace('old','repeat')
  writeFileSync(join(root,'dup.md'),before)
  git(['add','--all'])
  writeFileSync(join(root,'dup.md'),after)
  const current='// hand edit\n'+after
  const files=new Map([['dup.md',current]])
  const read=async diff=>{
    const s=parseSession(diff)
    await prepareGitEvidence(s,files)
    return planTurn(s.turns[0],files).files[0]
  }
  const short=await read(git(['diff','--full-index','-U3']))
  assert.equal(short.edits[0].indexStatus,'different')
  assert.equal(short.patch,'')
  const wide=git(['diff','--full-index','-U60000'])
  const checked=await read(wide)
  assert.equal(checked.edits[0].indexStatus,'wholeDiff')
  assert.equal(checked.proposed,'// hand edit\n'+before)
  const inconsistent=await read(wide.replace('-old','-unrelated'))
  assert.equal(inconsistent.actions[0].reason,'inconsistentGit')
  assert.equal(inconsistent.patch,'')
  const incomplete=await read(wide.replace(' repeat\n',' unrelated\n'))
  assert.equal(incomplete.edits[0].indexStatus,'different')
  assert.equal(incomplete.patch,'')
})
