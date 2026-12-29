// Seeded property checks over small synthetic files. These exercise textual
// invariants. They cannot determine who wrote a particular matching line.
import assert from 'node:assert/strict'
import { asLF, filePatch } from '../src/diff.mjs'
import { parseGitPatch } from '../src/unified.mjs'
import { planTurn } from '../src/engine.mjs'
const count=Number(process.argv[2] || 10000)
if (!Number.isSafeInteger(count) || count<1 || count>1000000) throw new Error('Use a number from 1 to 1000000')
let seed=20261229
const random=n=>(seed=Math.imul(1664525,seed)+1013904223>>>0)%n
const item=arr=>arr[random(arr.length)]
const words=['alpha','β','// 标题','{','}',')','', '💡', 'some spaces','a\tb','text']
const fragment=()=>Array.from({length:random(25)},()=>item(words))
const write=(lines,crlf,terminal=true)=>lines.length?lines.join(crlf)+(terminal?crlf:''):''
function reverse(edit,current) {
  return planTurn({edits:[{id:1,line:1,path:'t',...edit}]},new Map([['t',current]])).files[0]
}
let full=0,partial=0,adjusted=0,blocked=0
for(let i=0;i<count;i++) {
  const style=item(['\r\n','\n','\n'])
  const before=write(fragment(),style,random(3)>0)
  const after=write(fragment(),style,random(3)>0)
  if (asLF(before)!==asLF(after)) {
    const undo=reverse({before,after},after)
    assert.equal(undo.proposed,before,'Full exact reversal in case '+i)
    full++
    const [edit]=parseGitPatch(filePatch('t',before,after))
    const proposal=reverse(edit,after)
    for (const a of proposal.actions) if (a.selected) {
      assert.equal(a.pos,a.block.j,'Changed the wrong location in case '+i)
    }
    if(proposal.actions.every(a=>a.selected)) {
      assert.equal(proposal.proposed,before,'Unambiguous patch reversal in case '+i)
      partial++
    }
  }
  const a=fragment(),b=fragment()
  const old=write([...a,'initial '+i,...b],style)
  const agent=write([...a,'agent '+i,...b],style)
  const manual='human '+i
  const append=write([manual,...a,'agent '+i,...b,manual],style)
  const expected=write([manual,...a,'initial '+i,...b,manual],style)
  const changed=write([...a,manual,...b],style)
  const [patch]=parseGitPatch(filePatch('t',old,agent))
  for (const ev of [{before:old,after:agent},patch]) {
    const result=reverse(ev,append)
    assert.ok(result.proposed===append || result.proposed===expected,'Independent edit altered in case '+i)
    if (result.proposed===expected) adjusted++
    assert.equal(reverse(ev,changed).proposed,changed,'Overlapping edit altered in case '+i)
    blocked++
  }
}
console.log(JSON.stringify({seed:20261229,iterations:count,exactFull:full,exactPartial:partial,
  disjointReversed:adjusted,disjointHeld:2*count-adjusted,overlapsPreserved:blocked}))
