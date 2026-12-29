import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { parseHunks, parseGitPatch } from '../src/unified.mjs'
import { differences, filePatch, kmLines } from '../src/diff.mjs'
import { planTurn } from '../src/engine.mjs'
import { scratchGitEnv } from '../scripts/scratch-git.mjs'

function check(before, after, live, opts) {
  const entry = { id: 1, path: 'a.txt', line: 1, before, after }
  return planTurn({ edits: [entry] }, new Map([['a.txt', live]]), opts).files[0]
}
function fromDiff(diff, live, opts) {
  const entry = { id: 1, path: 'a.txt', line: 1, blocks: parseHunks(diff).blocks }
  return planTurn({ edits: [entry] }, new Map([['a.txt', live]]), opts).files[0]
}

test('undo only the earlier turn, preserve both neighbours and an extra line', () => {
  const res = check('a\nb\nc\n', 'a\nB\nc\n', 'X\nA\nB\nC\n')
  assert.equal(res.proposed, 'X\nA\nb\nC\n')
  assert.equal(res.actions[0].pos, 2)
})
test('a different later edit to the same line blocks the inverse', () => {
  const f = check('let x = 1\n', 'let x = 2\n', 'let x = 3\n')
  assert.equal(f.actions[0].reason, 'overlap')
  assert.equal(f.patch, '')
})
test('flag a later edit within three context lines and show current neighbours', () => {
  const A='head\na\nb\nc\nold\ne\nf\ng\nend\n', B=A.replace('old','new')
  const C=B.replace('c\n','changed\n').replace('g\n','manual\n')
  const f=check(A,B,C)
  const {nearby,context}=f.actions[0]
  assert.equal(nearby,true)
  assert.deepEqual(context.left.at(-1),{line:'changed\n',later:true})
  assert.deepEqual(context.right.at(-1),{line:'manual\n',later:true})
  assert.deepEqual(context.right[0],{line:'e\n',later:false})
  assert.equal(f.proposed,C.replace('new','old'))
  assert.equal(check(A,B,B.replace('end','edited')).actions[0].nearby,undefined)
  const gap=check(A,B,B.replace('e\n','')).actions[0]
  assert.equal(gap.nearby,true)
  assert.equal(gap.context.highlighted,false)
  const edits=[{path:'x',id:1,before:A,after:B}]
  const files=new Map([['x',C]])
  assert.equal(planTurn({edits},files).nearby,1)
  assert.equal(planTurn({edits},files,{skip:new Set(['1:0'])}).nearby,0)
  edits.push({path:'x',id:2,before:C,after:C+'last\n'})
  const interim=planTurn({edits},new Map([['x',C+'last\n']])).files[0].actions[0]
  assert.equal(interim.nearby,true)
  assert.equal(interim.context,undefined)
})
test('a changed hunk does not bury a separate good hunk', () => {
  const f = check('red\n-\nblue\n', 'hot\n-\ncold\n', 'hot\n-\nmanual\n')
  assert.equal(f.proposed, 'red\n-\nmanual\n')
  assert.deepEqual(f.actions.map(a => a.reason), ['', 'overlap'])
})
test('a hunk can be excluded without altering any other lines', () => {
  const f = check('red\n-\nblue\n', 'hot\n-\ncold\n', 'hot\n-\ncold\n', { skip: new Set(['1:0']) })
  assert.equal(f.proposed, 'hot\n-\nblue\n')
})
test('two writes in one turn unwind last to first', () => {
  const changes = [['old', 'mid'], ['mid', 'new']]
  const edits = changes.map(([before, after], i) => ({ before, after, path: 'a', id: i + 1 }))
  assert.equal(planTurn({ edits }, new Map([['a', 'new']])).files[0].proposed, 'old')
  const plan = planTurn({ edits }, new Map([['a', 'new']]), { skip: new Set(['2:0']) })
  assert.equal(plan.patch, '')
})
test('other sessions and index-only files are not in the plan', () => {
  const plan = planTurn({ edits: [{ id: 1, path: 'a', before: '0', after: '1' }] },
    new Map([['a', '1'], ['b', '2']]))
  assert.deepEqual(plan.files.map(f => f.path), ['a'])
})
test('a created file can only be removed with explicit consent and exact contents', () => {
  assert.equal(check(null, 'x', 'x').actions[0].reason, 'held')
  const remove = new Set(['1:0'])
  assert.equal(check(null, 'x', 'x', { remove }).proposed, null)
  assert.equal(check(null, 'x', 'x\n', { remove }).actions[0].reason, 'changedCreation')
  assert.equal(check(null, 'x', null, { remove }).actions[0].reason, 'already')
})
test('missing, not supplied and re-created files are distinct', () => {
  assert.equal(check('x', null, null).proposed, 'x')
  assert.equal(check('x', null, undefined).actions[0].reason, 'unloaded')
  assert.equal(check('x', null, 'user').actions[0].reason, 'recreated')
  assert.equal(check('x', 'y', null).actions[0].reason, 'missing')
})
test('an already-undone edit does not produce a patch', () => {
  const f = check('x', 'y', 'x')
  assert.equal(f.actions[0].reason, 'already')
  assert.equal(f.patch, '')
})
test('partial patch with duplicate post-images is held', () => {
  const f = fromDiff('@@ -1,3 +1,3 @@\n start\n-b\n+B\n end\n', 'start\nB\nend\n'.repeat(2))
  assert.equal(f.actions[0].reason, 'ambiguous')
})
test('one matching, shifted partial hunk keeps surrounding bytes', () => {
  const f = fromDiff('@@ -10,3 +10,3 @@\n start\n-b\n+B\n end\n', '\ufeffpre\r\nstart\r\nB\r\nend\r\nx')
  assert.equal(f.proposed, '\ufeffpre\r\nstart\r\nb\r\nend\r\nx')
})
test('unanchored deleted gap is not guessed', () => {
  const f = fromDiff('@@ -1,2 +1 @@\n start\n-b\n', 'start\n')
  assert.equal(f.actions[0].reason, 'noContext')
})
test('anchored deleted gap is restored once only', () => {
  const h = '@@ -1,3 +1,2 @@\n start\n-b\n end\n'
  const f = fromDiff(h, 'start\nend\n')
  assert.equal(f.proposed, 'start\nb\nend\n')
  assert.equal(fromDiff(h, f.proposed).patch, '')
})
test('a later modification filling a deleted gap wins', () => {
  assert.equal(check('a\nb\nc\n', 'a\nc\n', 'a\nmine\nc\n').patch, '')
})
test('line endings are kept; mixed and bare CR inputs fail closed', () => {
  assert.equal(check('a\nb\n', 'a\nB\n', 'a\r\nB\r\n').proposed, 'a\r\nb\r\n')
  assert.equal(check('a\nb\n', 'a\nB\n', 'a\r\nB\n').actions[0].reason, 'lineEnding')
  assert.equal(check('a\nb\n', 'a\nB\n', 'a\rB\n').actions[0].reason, 'lineEnding')
})
test('malformed or unsafe git patches are rejected', () => {
  for (const text of ['--- a/x\n+++ b/x\n@@ -1,4 +1,1 @@\n-a\n+b\n',
    '--- a/x\n+++ b/../x\n@@ -1 +1 @@\n-a\n+b\n', 'GIT binary patch', '--- a/x\n+++ b/y\n@@ -1 +1 @@\n-a\n+b\n',
    'diff --git a/x b/x\nnew file mode 120000\n--- /dev/null\n+++ b/x\n@@ -0,0 +1 @@\n+target\n']) {
    assert.throws(() => parseGitPatch(text))
  }
})
test('Git applies output to a real worktree while leaving the index alone', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'keepmine-git-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const env = scratchGitEnv(cwd)
  const git = (args, input) => execFileSync('git', args, { cwd, env, input, encoding: 'utf8' })
  git(['init', '-q', '--template='])
  git(['config', 'core.autocrlf', 'false'])
  const cases = [
    ['test.js', 'before\n', 'after\n'],
    ['empty.txt', '', 'more'],
    ['less.txt', 'more', ''],
    ['documents/with space.md', 'mine\none\n', 'mine\ntwo\n'],
    ['nested/你好.txt', '\ufeff语文\r\nabc\r\n', '\ufeff数学\r\nabc\r\n'],
    ['no-newline', 'a\nb', 'a\nB\n'],
    ['restore.txt', null, 'hello'],
    ['restore-empty.txt', null, ''],
    ['remove-empty.txt', '', null],
    ['remove.txt', 'hello', null],
    ['distant.txt', 'old\n' + 'q\n'.repeat(20) + 'old', 'new\n' + 'q\n'.repeat(20) + 'new']
  ]
  for (const [name, current] of cases) {
    if (current === null) continue
    mkdirSync(dirname(join(cwd, name)), { recursive: true })
    writeFileSync(join(cwd, name), current)
  }
  git(['add', '--all'])
  writeFileSync(join(cwd, 'test.js'), 'before\n')
  const index = git(['ls-files', '-s'])
  const patch = cases.map(args => filePatch(...args)).join('')
  git(['apply', '--check', '-'], patch)
  git(['apply', '-'], patch)
  for (const [name, , target] of cases) {
    if (target === null) assert.equal(existsSync(join(cwd, name)), false)
    else assert.equal(readFileSync(join(cwd, name), 'utf8'), target)
  }
  assert.equal(git(['ls-files', '-s']), index)
})
test('1,500 seeded file pairs round trip through the line diff and full undo', () => {
  let seed = 42
  const random = n => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) % n
  const text = () => Array.from({ length: random(18) }, () => ['A', 'B', '', '🏠', '*', '中', 'a\tb'][random(7)]).join('\n')
  for (let n = 0; n < 1500; n++) {
    const before = text(), after = text()
    const a = kmLines(before), b = kmLines(after)
    for (const h of differences(a, b).reverse()) a.splice(h.i, h.old.length, ...h.now)
    assert.equal(a.join(''), after)
    assert.equal(check(before, after, after).proposed, before)
  }
})
test('large mostly unchanged file uses bounded diff, keeps a later intermediate change', () => {
  const a = Array.from({ length: 9000 }, (_, i) => i + '\n')
  const b = a.slice()
  b[5] = 'start\n'; b[8931] = 'end\n'
  const c = b.slice()
  c[5021] = 'hand-edit\n'
  const file = check(a.join(''), b.join(''), c.join(''))
  a[5021] = 'hand-edit\n'
  assert.equal(file.proposed, a.join(''))
})
test('hold a unique post-image if a later edit could have hidden its twin', () => {
  const f = fromDiff('@@ -1,3 +1,3 @@\n left\n-a\n+b\n right\n', 'left\nmanual\nright\nleft\nb\nright\n')
  assert.equal(f.actions[0].reason,'ambiguous')
  assert.equal(f.patch,'')
})
test('earlier two-file turn leaves a prior manual line, later edits and unrelated files intact', () => {
  const edits = [
    { id: 1, path: 'app.js', before: '// hand edit\nlaunch(false)\n', after: '// hand edit\nlaunch(true)\n' },
    { id: 2, path: 'prompt.txt', before: 'hello\n', after: 'hi\n' }
  ]
  const files = new Map([['app.js','// hand edit\nlaunch(true)\nextra()\n'],['prompt.txt','hi\nlater\n'],['notes','keep']])
  const p = planTurn({edits},files)
  assert.equal(p.changed,2)
  assert.deepEqual(p.files.map(f=>f.proposed),['// hand edit\nlaunch(false)\nextra()\n','hello\nlater\n'])
  assert.doesNotMatch(p.patch,/notes/)
  assert.equal(files.get('app.js'),'// hand edit\nlaunch(true)\nextra()\n')
})
test('1,000 seeded disjoint human edits survive; same-line replacements are blocked', () => {
  let seed = 1817
  const next = n => (seed = Math.imul(1664525,seed)+1013904223>>>0)%n
  for (let n=0;n<1000;n++) {
    const a = Array.from({length:5+next(18)},(_,i)=>'line '+i+'\n')
    const i = next(a.length), j = (i+1+next(a.length-1))%a.length
    const b = a.slice()
    b[i] = 'agent '+n+'\n'
    const c = b.slice()
    c[j] = 'mine '+n+'\n'
    const d = a.slice(); d[j]=c[j]
    assert.equal(check(a.join(''),b.join(''),c.join('')).proposed,d.join(''))
    c[i] = 'newer '+n+'\n'
    assert.equal(check(a.join(''),b.join(''),c.join('')).patch,'')
  }
})

test('never duplicate a deleted helper that was restored elsewhere', () => {
  const before = 'top\nfunction helper() {}\nend\n'
  const after = 'top\nend\n'
  const live = 'top\nend\n// moved here\nfunction helper() {}\n'
  for (const target of [after, 'top\nupdated\nend\n']) {
    const current = live.replace(after, target)
    const f = check(before, target, current)
    assert.equal(f.actions[0].reason, 'ambiguous')
    assert.equal(f.proposed, current)
  }
})

test('even a three-way match holds an intact twin beside a modified region', () => {
  const before = 'first\nask\nend\n', after = 'first\nanswer\nend\n'
  const diff = '@@ -1,3 +1,3 @@\n first\n-ask\n+answer\n end\n'
  for (const body of ['mine\n', 'mine\nextra\n', '']) {
    const changed = 'first\n' + body + 'end\n'
    for (const current of [changed + after, after + changed]) {
      for (const f of [check(before,after,current),fromDiff(diff,current)]) {
        assert.equal(f.actions[0].reason,'ambiguous')
        assert.equal(f.patch,'')
      }
    }
  }
})

test('a later edit reducing the number of identical regions cannot transfer authorship', () => {
  const group = '1\n2\n3\nafter\n4\n5\n6\n'
  const after = group + group
  const earlier = after.replace('after','before')
  assert.equal(check(earlier,after,group).patch,'')
  assert.equal(check(earlier,after,after).proposed,earlier)
})

test('leave a re-created file intact even when it contains a match for an older edit', () => {
  for (const later of [
    {before:'middle\n',after:null},
    {before:null,after:'middle\nmy copy\n'},
    {unverifiedAdd:true,after:'middle\nmy copy\n'}
  ]) {
    const edits = [{id:1,path:'file',before:'before\n',after:'middle\n'},{id:2,path:'file',...later}]
    const plan=planTurn({edits},new Map([['file','middle\nmy copy\n']]))
    assert.equal(plan.patch,'')
    assert.equal(plan.files[0].actions[0].reason,'boundary')
  }
})

test('show current conflicting lines only between two unique anchors',()=>{
  const diff='@@ -1,3 +1,3 @@\n start\n-old\n+new\n end\n'
  const a=fromDiff(diff,'outside\nstart\nmine\nmore\nend\n')
  assert.deepEqual(a.actions[0].excerpt,{start:2,lines:['mine\n','more\n']})
  assert.equal(a.patch,'')
  assert.equal(fromDiff(diff,'start\nstart\nmine\nend\n').actions[0].excerpt,undefined)
  assert.equal(fromDiff(diff,'end\nmine\nstart\n').actions[0].excerpt,undefined)
  assert.equal(fromDiff(diff,'start\n'+'mine\n'.repeat(101)+'end\n').actions[0].excerpt,undefined)
  const before='start\nold\nend\n', after='start\nnew\nend\n'
  const f=check(before,after,'start\nmanual\nend\n')
  assert.deepEqual(f.actions[0].excerpt,{start:1,lines:['manual\n']})
  const edits=[{id:1,path:'x',before,after},{id:2,path:'x',before:'start\nmanual\nend\n',after:'start\nlast\nend\n'}]
  assert.equal(planTurn({edits},new Map([['x','start\nlast\nend\n']])).files[0].actions[0].excerpt,undefined)
})
test('per-file counts reflect selected net lines, including code that resembles patch headers',()=>{
  const a=check('++ test\nblank\nsecond\n','-- test\nblank\nthird\n','-- test\nblank\nthird\n',
    {skip:new Set(['1:1'])})
  assert.equal(a.added,1)
  assert.equal(a.removed,1)
  assert.equal(check('one\n\ntwo',null,null).added,3)
  assert.equal(check(null,'a\nb','a\nb',{remove:new Set(['1:0'])}).removed,2)
})
test('a path exceeding the per-file limit leaves other paths available for review',()=>{
  const edits=Array.from({length:101},(_,i)=>({path:'x',id:i+1,before:String(i),after:String(i+1)}))
  edits.push({path:'y',id:102,before:'old',after:'new'})
  const plan=planTurn({edits},new Map([['x','101'],['y','new']]))
  assert.equal(plan.files[0].actions[0].reason,'complex')
  assert.equal(plan.files[0].patch,'')
  assert.equal(plan.files[1].proposed,'old')
  assert.equal(plan.blocked,1)
})

test('CRLF before an empty or unterminated result is recovered when the original style is known',()=>{
  const before='start\r\nbody\r\nend\r\n'
  for (const after of ['', 'one line','new\nfile\n']) {
    assert.equal(check(before,after,after).proposed,before)
  }
  const plain='@@ -1,3 +1 @@\n-start\r\n-body\r\n-end\r\n+one line\n\\ No newline at end of file\n'
  assert.equal(fromDiff(plain,'one line').proposed,before)
  assert.throws(()=>parseHunks(plain.replace('-start\r\n','-start\n')),/lineEnding/)
})
test('one repeated anchor and a changed twin are enough to hold a possible wrong-location match',()=>{
  const before='left\nold\nright\n',after='left\nnew\nright\n'
  const hunk='@@ -1,3 +1,3 @@\n left\n-old\n+new\n right\n'
  for (const live of ['left\nmanual\nother\n'+after,after+'other\nmanual\nright\n',
    'left\nmanual\n'+after,after+'manual\nright\n']) {
    for(const f of [check(before,after,live),fromDiff(hunk,live)]) {
      assert.equal(f.actions[0].reason,'ambiguous')
      assert.equal(f.patch,'')
    }
  }
})

test('unique later insertions can disambiguate repeated regions without overriding later writes',()=>{
  const block='a\nb\nc\n'
  const after=block.repeat(3)
  const before=block+'a\nold\nc\n'+block
  const current='intro\n'+block+'between\n'+block.repeat(2)+'tail\n'
  const f=check(before,after,current)
  assert.equal(f.proposed,'intro\n'+block+'between\na\nold\nc\n'+block+'tail\n')
  assert.equal(check(before,after,after+'old\n').patch,'')
  assert.equal(check(before,after,after+'b\n').patch,'')
  const inner=check('one\nold\nend\n','one\nnew-a\nnew-b\nend\n','one\nnew-a\nmy addition\nnew-b\nend\n')
  assert.equal(inner.patch,'')
  assert.equal(inner.actions[0].reason,'overlap')
})

test('an empty gap in another copy cannot be used to report an interrupted insertion as already undone',()=>{
  const left='open\nleft\ninside\n',right='end\nright\nclose\n'
  const before=left+right+'divider\n'+left+right
  const after=left+'first\nsecond\n'+right+'divider\n'+left+right
  const live=left+'first\nmy new work\nsecond\n'+right+'different\n'+left+right
  const file=check(before,after,live)
  assert.equal(file.actions[0].reason,'overlap')
  assert.equal(file.patch,'')
  const clean=check('start\nold\nend\ntail\n','start\nnew\nend\ntail\n','start\nold\nend\ntail\nmore\n')
  assert.equal(clean.actions[0].reason,'already')
})
