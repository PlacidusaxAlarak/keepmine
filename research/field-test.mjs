// Run from a checkout. Supply a private directory with the verified raw
// objects. Never load, import or execute the sampled files as code.
import { spawnSync, execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { mkdtempSync,readFileSync,writeFileSync,rmSync } from 'node:fs'
import { parseSession } from '../src/parse.mjs'
import { prepareGitEvidence } from '../src/git-evidence.mjs'
import { planTurn } from '../src/engine.mjs'
import { kmLines } from '../src/diff.mjs'
import { scratchGitEnv } from '../scripts/scratch-git.mjs'

if(!process.argv[2]) throw new Error('Provide the private blob directory')
const blobDir=resolve(process.argv[2])
const group=process.argv[3]==='holdout'?'field-holdout':'field-pairs'
const manifest=JSON.parse(readFileSync(new URL('results/'+group+'.json',import.meta.url)))
const sample=manifest.filter(entry=>entry.status==='included')
const temp=mkdtempSync(join(tmpdir(),'keepmine-field-'))
const env=scratchGitEnv(temp)
const gitFlags=['-c','core.autocrlf=false']
function git(args,input) {
  return execFileSync('git',[...gitFlags,...args],{cwd:temp,env,input,maxBuffer:32*1024*1024}).toString('utf8')
}
function bytes(id) {
  if(!/^[a-f0-9]{40}$/.test(id)) throw new Error('Invalid Git object name')
  const payload=readFileSync(join(blobDir,id+'.bin'))
  if (payload.length>256*1024 || payload.includes(0) || git(['hash-object','--stdin'],payload).trim()!==id)
    throw new Error('Mismatched file bytes for '+id)
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(payload)
}
const marker='KEEP_MINE_SYNTHETIC_EDIT_20261229'
const modes=['short','complete','prepend','overlap','widePrepend','wideOverlap']
const rows=[]
const empty=()=>Object.fromEntries(modes.map(key=>[key,{}]))
const totals=empty()
let unsafe=0,applied=0
const failure=(i,mode,kind)=>{
  unsafe++
  console.error('Check failed',i,mode,kind)
  return 'failed'
}
async function evaluate(i,mode,patch,name,before,after) {
  const prepended=mode==='prepend'||mode==='widePrepend',overlap=mode==='overlap'||mode==='wideOverlap'
  const stamp=marker+(after.includes('\r\n')?'\r\n':'\n')
  let target=prepended?stamp+before:before
  let current=prepended?stamp+after:after
  let session
  try {session=parseSession(patch)}
  catch (e) {
    if (['unsupportedPatch','badPatch','lineEnding','textLimit','unsafe'].includes(e.message))
      return 'unsupported-'+e.message
    throw e
  }
  const turn=session.turns[0]
  const edit=turn.edits[0]
  let protectedIndex=-1,protectedLine=-1
  if (overlap) {
    protectedIndex=edit.blocks.findIndex(h=>h.now.length)
    if (protectedIndex<0) return 'not-applicable'
    const original=kmLines(after)
    const at=edit.blocks[protectedIndex].j
    protectedLine=at
    original[at]=marker+(original[at].match(/\r?\n$/)?.[0] || '')
    current=original.join('')
    target=null
  }
  const files=new Map([[name,current]])
  await prepareGitEvidence(session,files)
  const plan=planTurn(turn,files)
  const file=plan.files[0]
  const result=file.proposed
  if (mode==='complete' && edit.indexStatus!=='matched') return failure(i,mode,'blob identity')
  if (prepended && !result.startsWith(stamp)) return failure(i,mode,'prefix')
  if (overlap && (result.split(marker).length!==2 || file.actions.some(a=>a.selected && a.pos<=protectedLine &&
      protectedLine<a.pos+a.block.now.length))) return failure(i,mode,'overlap')
  for(const action of file.actions) {
    if (action.selected && action.pos!==action.block.j+(prepended?1:0))
      return failure(i,mode,'location')
  }
  if(plan.patch) {
    writeFileSync(join(temp,name),current)
    for (const extra of [['--check'],[]]) {
      const check=spawnSync('git',[...gitFlags,'apply','--whitespace=nowarn',...extra,'-'],
        {cwd:temp,env,input:plan.patch,stdio:['pipe','ignore','ignore']})
      if (check.status!==0) return failure(i,mode,'git apply')
    }
    if(!readFileSync(join(temp,name)).equals(Buffer.from(result))) return failure(i,mode,'output bytes')
    applied++
  }
  if(overlap) return plan.patch?'protected-plus-disjoint':'protected-held'
  if(result===target) return 'exact'
  if (!plan.patch) return 'held'
  if (!file.actions.some(a=>a.reason)) return failure(i,mode,'incomplete output presented as complete')
  return 'partial'
}

try {
  git(['init','-q','--object-format=sha1','--template='])
  const cases=sample.map((entry,i)=>{
    const name='case-'+String(i+1).padStart(3,'0')+'.txt'
    const before=bytes(entry.original),after=bytes(entry.result)
    if (before.includes(marker)||after.includes(marker)) throw new Error('Marker collision')
    writeFileSync(join(temp,name),before)
    return {name,entry,before,after}
  })
  git(['add','--all'])
  const index=git(['ls-files','-s'])
  for(const {name,after} of cases) writeFileSync(join(temp,name),after)
  function inputs(format,context=3) {
    const raw=git(['diff','--no-ext-diff','--no-textconv','--no-color','--no-renames','--unified='+context,format])
    return new Map(raw.split(/^(?=diff --git )/m).map(patch=>{
      const name=/^diff --git a\/(case-\d+\.txt) b\//.exec(patch)?.[1]
      if (!name) throw new Error('Unknown diff header')
      return [name,patch]
    }))
  }
  const small=inputs('--abbrev=7'),full=inputs('--full-index'),wide=inputs('--full-index',60000)
  for(const [i,{name,entry,before,after}] of cases.entries()) {
    const item={case:i+1,repo:entry.repo,commit:entry.commit}
    for (const mode of modes) {
      const diff=(mode==='short'?small:mode.startsWith('wide')?wide:full).get(name)
      if (!diff) throw new Error('Missing comparison '+name)
      const status=await evaluate(i+1,mode,diff,name,before,after)
      item[mode]=status
      totals[mode][status]=(totals[mode][status]||0)+1
    }
    rows.push(item)
  }
  if (git(['ls-files','-s'])!==index) throw new Error('Test index changed')
  const columns=['case','repo','commit',...modes]
  console.log(columns.join(','))
  for(const row of rows) console.log(columns.map(k=>row[k]).join(','))
  console.error(JSON.stringify({pairs:rows.length,applied,unsafe,totals}))
  if (unsafe) process.exitCode=1
} finally { rmSync(temp,{recursive:true,force:true}) }
