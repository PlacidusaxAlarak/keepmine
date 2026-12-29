// Compare an independent three-way text merge with a KeepMine proposal on
// real consecutive versions of the same public path. Git is a comparator,
// not ground truth about what a user wanted. No source content is printed.
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { mkdtempSync,readFileSync,writeFileSync,rmSync } from 'node:fs'
import { parseSession } from '../src/parse.mjs'
import { prepareGitEvidence } from '../src/git-evidence.mjs'
import { planTurn } from '../src/engine.mjs'
import { parseHunks } from '../src/unified.mjs'
import { scratchGitEnv } from '../scripts/scratch-git.mjs'

if(!process.argv[2]) throw new Error('Provide a directory of verified Git blobs')
const dir=resolve(process.argv[2])
const chains=JSON.parse(readFileSync(new URL('results/chains.json',import.meta.url))).filter(row=>row.status==='included')
const temp=mkdtempSync(join(tmpdir(),'keepmine-natural-'))
const env=scratchGitEnv(temp)
function git(args,input) {
  const r=spawnSync('git',['-c','core.autocrlf=false',...args],
    {cwd:temp,env,input,maxBuffer:8*1024*1024})
  const conflicts=args[0]==='merge-file' && r.status>=1 && r.status<=127
  const distinct=args.includes('--no-index') && r.status===1
  if (r.error || r.status!==0 && !conflicts && !distinct)
    throw new Error('Git command failed during '+args[0])
  return r
}
function read(id) {
  if(!/^[a-f0-9]{40}$/.test(id)) throw new Error('Invalid object identifier')
  const data=readFileSync(join(dir,id+'.bin'))
  if(data.length>256*1024 || data.includes(0) || git(['hash-object','--stdin'],data).stdout.toString().trim()!==id)
    throw new Error('Invalid input bytes for '+id)
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data)
}
// Compare actual selected ranges in C against a separate Git diff B -> C.
// Different diff algorithms can place identical lines at different indices.
function audit(actions) {
  const diff=git(['diff','--no-index','--no-ext-diff','--no-textconv','--no-color','-U0','B','C']).stdout.toString()
  const start=diff.indexOf('@@ -')
  if (start<0) throw new Error('Missing comparison B to C')
  const changes=parseHunks(diff.slice(start)).blocks
  let shared=0,inside=0,edge=0
  for (const a of actions) {
    if (!a.selected) continue
    const from=a.pos,to=from+a.block.now.length
    for (const m of changes) {
      const x=m.j,y=x+m.now.length
      shared+=Math.max(0,Math.min(to,y)-Math.max(from,x))
      if (to===x || y===from) edge++
      if ((from<x && x<to && x===y) || (x<from && from<y && from===to)) inside++
    }
  }
  return [shared,inside,edge]
}
const summary={}
let checked=0,overlapping=0,adjacent=0,warned=0
try {
  git(['init','-q','--template=','--object-format=sha1'])
  console.log('case,repo,earlier,later,git,proposal,comparison,selected,held,already,sharedLines,interiorGaps,boundaryPairs,nearby')
  for (const [i,r] of chains.entries()) {
    const [a,b,c]=[r.a,r.b,r.c].map(read)
    if (a===b || b===c) throw new Error('Expected two changes')
    const local='case.txt'
    for(const [name,text] of [['A',a],['B',b],['C',c],[local,a]]) writeFileSync(join(temp,name),text)
    const merge=git(['merge-file','-q','-p','C','B','A'])
    const clean=merge.status===0
    git(['add','--',local])
    const index=git(['ls-files','--stage']).stdout
    writeFileSync(join(temp,local),b)
    const diff=git(['diff','--full-index','-U60000','--no-ext-diff','--no-color','--no-textconv','--',local]).stdout.toString('utf8')
    const files=new Map([[local,c]])
    let session
    try { session=parseSession(diff) } catch(e) {
      if (!['lineEnding','textLimit','badPatch'].includes(e.message)) throw e
    }
    let state='unsupported',match='unscored',stats=['','','','','','','']
    if (session) {
      await prepareGitEvidence(session,files)
      const edit=session.turns[0].edits[0]
      if (!['wholeDiff','already'].includes(edit.indexStatus)) throw new Error('Pair verification failed for case '+(i+1))
      const plan=planTurn(session.turns[0],files)
      const expected=Buffer.from(plan.files[0].proposed)
      state=plan.patch?(plan.blocked?'partial':'proposed'):(plan.blocked?'held':'unchanged')
      const [shared,inside,edge]=audit(plan.files[0].actions)
      if (shared||inside) overlapping++
      if (edge) adjacent++
      if (plan.nearby) warned++
      stats=[plan.selected,plan.blocked,plan.already,shared,inside,edge,plan.nearby]
      if (clean) match=expected.equals(merge.stdout)?'same':'different'
      if (plan.patch) {
        writeFileSync(join(temp,local),c)
        for(const opts of [['--check'],[]]) git(['apply','--whitespace=nowarn',...opts,'-'],plan.patch)
        if (!readFileSync(join(temp,local)).equals(expected)) throw new Error('Patch output mismatch')
        if (!index.equals(git(['ls-files','--stage']).stdout)) throw new Error('Staged entries changed')
        checked++
      }
    }
    const basis=clean?'clean':'conflict'
    const key=[basis,state,match].join('/')
    summary[key]=(summary[key]||0)+1
    console.log([i+1,r.repo,r.earlier,r.later,basis,state,match,...stats].join(','))
  }
  console.error(JSON.stringify({chains:chains.length,checked,overlapping,adjacent,warned,summary}))
  if (overlapping) process.exitCode=1
} finally { rmSync(temp,{recursive:true,force:true}) }
