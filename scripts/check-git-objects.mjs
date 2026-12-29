// Generate disposable repositories with identical, deterministic test data.
// Compare a regular text diff with the same diff carrying full object IDs.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseSession } from '../src/parse.mjs'
import { planTurn } from '../src/engine.mjs'
import { prepareGitEvidence } from '../src/git-evidence.mjs'
import { asLF } from '../src/diff.mjs'
import { scratchGitEnv } from './scratch-git.mjs'

const size=500
const words=['let x = 4','return','}','','{','雪','β','// heading','🙂','end','let y = true']
let seed=99
function next(max) {
  seed^=seed<<13; seed^=seed>>>17; seed^=seed<<5
  return Math.floor((seed>>>0)*max/4294967296)
}
const line=()=>words[next(words.length)]
const data=Array.from({length:size},(_,i)=>{
  const eol=i%3===0?'\r\n':'\n'
  const lines=Array.from({length:6+next(40)},line)
  const text=rows=>rows.join(eol)+(rows.length && next(2)?eol:'')
  const prefix=i%11===1?'\ufeff':''
  const before=i%10===0?'':prefix+text(lines)
  let after=prefix+text(lines.map(v=>next(4)===0?line():v))
  if(i%10===1) after=''
  if(i%10===2) after='single new line'
  if(asLF(before)===asLF(after)) after+=' extra'
  return ['f-'+i+'.txt',before,after]
})
for (const format of process.argv.length>2?process.argv.slice(2):['sha1','sha256']) {
  if (!['sha1','sha256'].includes(format)) throw new Error('Use sha1 or sha256')
  const cwd=mkdtempSync(join(tmpdir(),'keepmine-git-proof-'))
  const env=scratchGitEnv(cwd)
  const git=(args,input)=>execFileSync('git',['-c','core.autocrlf=false','-c','core.whitespace=cr-at-eol',
    ...args],{cwd,env,input,encoding:'utf8',maxBuffer:32*1024*1024})
  try {
    git(['init','-q','--template=','--object-format='+format])
    const files=new Map()
    for(const [path,before] of data) writeFileSync(join(cwd,path),before)
    git(['add','--all'])
    const index=git(['ls-files','-s'])
    for(const [path,,after] of data) {
      writeFileSync(join(cwd,path),after)
      files.set(path,after)
    }
    const args=['diff','--no-ext-diff','--no-color','--no-textconv']
    const totals={}
    for (const style of ['--abbrev=7','--full-index']) {
      const session=parseSession(git([...args,style]))
      const turn=session.turns[0]
      assert.equal(turn.edits.length,size)
      await prepareGitEvidence(session,files)
      const plan=planTurn(turn,files)
      const restored=new Map(plan.files.map(f=>[f.path,f]))
      let exact=0
      for(const [path,before] of data) {
        const f=restored.get(path)
        if (f.proposed===before) exact++
        if (style==='--full-index') {
          assert.equal(f.edits[0].indexStatus,'matched',path)
          assert.equal(f.proposed,before,path)
        }
      }
      totals[style]={exact,filesWithPatch:plan.changed,heldBlocks:plan.blocked}
      if (style==='--full-index') {
        git(['apply','--whitespace=nowarn','--check','-'],plan.patch)
        git(['apply','--whitespace=nowarn','-'],plan.patch)
        for(const [path,before] of data) assert.equal(readFileSync(join(cwd,path),'utf8'),before,path)
        assert.equal(git(['ls-files','-s']),index)
      }
    }
    console.log(JSON.stringify({format,files:size,seed:99,totals}))
  } finally { rmSync(cwd,{recursive:true,force:true}) }
}
