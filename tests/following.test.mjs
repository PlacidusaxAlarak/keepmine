import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { planTurn } from '../src/engine.mjs'
import { parseSession } from '../src/parse.mjs'
import { receipt } from '../src/archive.mjs'
import { parseHunks } from '../src/unified.mjs'
import { kmLines, filePatch } from '../src/diff.mjs'

const path='theme.css'
const newLog=(turns) => ({source:'test',turns:turns.map((edits,i)=>({number:i+1,edits}))})
const full=(id,before,after,file=path)=>({id,line:id,before,after,path:file})
function partial(id,before,after) {
  const patch=filePatch(path,before,after)
  const {blocks}=parseHunks(patch.slice(patch.indexOf('@@ -')))
  return {id,line:id,blocks,path}
}
function review(session,text,n=0,opts={}) {
  const turn=session.turns[n]
  return planTurn(turn,new Map([[path,text]]),{...opts,session})
}
const A='start\nold\nend\n',B='start\nnew\nend\n',C='start\nextra\nend\n'

test('a later write of the same text protects only that part of an earlier turn',()=>{
  const session=parseSession(readFileSync('examples/rewrites/session.jsonl','utf8'))
  const current=readFileSync('examples/rewrites/theme.css','utf8')
  const plan=review(session,current)
  assert.equal(plan.files[0].proposed,current.replace('radius: 0','radius: 12px'))
  assert.equal(plan.selected,1)
  assert.equal(plan.blocked,1)
  const detail=receipt(session,session.turns[0],plan).files[0]
  assert.deepEqual(detail.laterTurns,[3,2])
  assert.deepEqual(detail.blocks,[{record:3,state:'laterWrite',protectedBy:3},{record:3,state:'selected'}])
  assert.equal(review(session,current,2).files[0].proposed,current.replace('gray','teal'))
  assert.equal(review(session,current,0,{skip:new Set(['1:1'])}).patch,'')
  assert.doesNotMatch(plan.patch,/^[+-].*color:/m)
})
test('CLI exposes later protection pruned to one path and produces a partial patch exit code',()=>{
  const run=arg=>spawnSync(process.execPath,['bin/keepmine.mjs','--session','examples/rewrites/session.jsonl',
    '--remap','--root','examples/rewrites','--only',path,'--turn','1',arg],{encoding:'utf8'})
  const json=run('--json')
  assert.equal(json.status,0,json.stderr)
  assert.equal(JSON.parse(json.stdout).files[0].blocks[0].protectedBy,3)
  assert.doesNotMatch(json.stdout,/card|gray|navy|teal|\/demo|radius/)
  const out=run('--patch')
  assert.equal(out.status,2)
  assert.match(out.stderr,/1 held/)
  assert.doesNotMatch(out.stdout,/^[+-].*color:/m)
  assert.match(out.stdout,/^\+  border-radius: 12px;/m)
})

test('coincident later writes stay protected for full and partial records with subsequent user edits',()=>{
  for (const first of [full,partial]) for(const next of [full,partial]) {
    const session=newLog([[first(1,A,B)],[next(2,B,C)],[next(3,C,B)]])
    for (const current of [B,B+'extra\n','manual\n'+B]) {
      const f=review(session,current).files[0]
      assert.equal(f.proposed,current)
      assert.equal(f.actions[0].reason,'laterWrite')
      assert.equal(f.actions[0].protectedBy,3)
    }
    assert.equal(review(session,B,2).files[0].proposed,C)
    assert.equal(review(session,A).patch,'')
  }
})
test('later creation, deletion or unverified overwrite separates path generations',()=>{
  for (const later of [[full(2,B,null),full(3,null,B)], [{id:2,path,unverifiedAdd:true,after:B}],
     [full(2,B,null)]]) {
    const session=newLog([[full(1,A,B)],later])
    const f=review(session,B).files[0]
    assert.equal(f.proposed,B)
    assert.equal(f.actions[0].reason,'laterPath')
  }
  const deleted=newLog([[full(1,A,null)],[full(2,null,B)],[full(3,B,null)]])
  assert.equal(review(deleted,null).files[0].proposed,null)
  const created=newLog([[full(1,null,A)],[full(2,A,B)],[full(3,B,A)]])
  const p=review(created,A,0,{remove:new Set(['1:0'])})
  assert.equal(p.patch,'')
  assert.equal(p.files[0].actions[0].reason,'laterPath')
})

test('other files and separate logs do not establish an order from their timestamps',()=>{
  const session=newLog([[full(1,A,B)],[full(2,C,B,'nested/'+path)]])
  const other=newLog([[full(1,C,B)]])
  assert.equal(review(session,B,0,{catalog:[session,other]}).files[0].proposed,A)
  const mixed=newLog([[full(3,C,B)],[full(1,A,B)]])
  assert.equal(review(mixed,B).files[0].proposed,C)
  assert.equal(review(mixed,B,1).files[0].actions[0].protectedBy,1)
})
test('interleaved writes in one path block that path only',()=>{
  const session=newLog([[full(1,A,B),full(3,C,B),full(4,A,B,'other.css')],[full(2,B,C)]])
  const plan=planTurn(session.turns[0],new Map([[path,B],['other.css',B]]),{session})
  assert.equal(plan.files[0].patch,'')
  assert.equal(plan.files[0].actions[0].reason,'interleaved')
  assert.equal(plan.files[1].proposed,A)
})
test('protection moves when another edit in this turn changes the number of preceding lines',()=>{
  for(const [a,b] of [['intro\n','one\ntwo\nthree\n'],['one\ntwo\nthree\n','intro\n']]) {
    const log=newLog([[full(1,a+A,a+B),full(2,a+B,b+B)],[full(3,b+B,b+C)],[full(4,b+C,b+B)]])
    const result=review(log,b+B)
    assert.equal(result.files[0].proposed,a+B)
    assert.equal(result.files[0].actions[0].protectedBy,3)
    assert.equal(result.files[0].actions[1].selected,true)
  }
})
test('a later deletion protects a matching empty gap; disjoint neighbouring replacements stay usable',()=>{
  const shortened='start\nend\n'
  const log=newLog([[full(1,A,shortened)],[full(2,shortened,C)],[full(3,C,shortened)]])
  assert.equal(review(log,shortened).files[0].actions[0].protectedBy,3)
  const after=B.replace('end','manual')
  const adjacent=newLog([[full(1,A,B)],[full(2,B,after)]])
  assert.equal(review(adjacent,after).files[0].proposed,A.replace('end','manual'))
})
test('the later-record bound holds busy paths without manufacturing new matches',()=>{
  const log=newLog([[full(1,A,B)],Array.from({length:101},(_,i)=>full(2+i,C,B))])
  assert.equal(review(log,B).files[0].actions[0].reason,'historyLimit')
  assert.equal(review(log,B).patch,'')
})
test('a repeated later match protects each plausible location and leaves an unrelated block available',()=>{
  const left='title\n'+A+B, right='heading\n'+B+B
  const twice=parseHunks('@@ -2 +2 @@\n-extra\n+new\n').blocks
  const log=newLog([[full(1,left,right)],[{path,id:2,blocks:twice}]])
  const result=review(log,right)
  assert.equal(result.files[0].proposed,'title\n'+B+B)
  assert.equal(result.files[0].actions[1].protectedBy,2)
  const many='new\n'.repeat(4000)
  const busy=newLog([[full(1,'old\n',many)],[{path,id:2,blocks:twice}]])
  assert.equal(review(busy,many).files[0].actions[0].reason,'historyLimit')
})
test('2,000 single-line cycles preserve the last rewrite and undo a separate block',()=>{
  let seed=13631
  const rand=n=>(seed=Math.imul(1664525,seed)+1013904223>>>0)%n
  for (let i=0;i<2000;i++) {
    const rows=Array.from({length:10+rand(24)},(_,j)=>'row '+j+'\n')
    const x=1+rand(rows.length-5),y=x+2+rand(rows.length-x-2)
    const a=rows.join('')
    rows[x]='wanted '+i+'\n'
    const expect=rows.join('')
    rows[y]='undo '+i+'\n'
    const b=rows.join('')
    rows[x]='middle '+i+'\n'
    const c=rows.join('')
    const first=i%2?full:partial,last=i%3?partial:full
    const session=newLog([[first(1,a,b)],[last(2,b,c)],[last(3,c,b)]])
    const extra='manual '+i+'\n'
    const p=review(session,extra+b)
    assert.equal(p.files[0].proposed,extra+expect)
    assert.equal(kmLines(p.files[0].proposed)[x+1], 'wanted '+i+'\n')
    assert.equal(p.blocked,1)
  }
})
