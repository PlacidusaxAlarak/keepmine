import { checkedText } from './common.mjs'
import { kmLines, asLF } from './diff.mjs'

// Interoperate with Git's canonical blob representation. Full object names
// can verify bytes against the supplied diff, never its origin or authorship.
async function gitBlob(text,algorithm) {
  const encoder=new TextEncoder()
  const bytes=encoder.encode(text)
  const header=encoder.encode('blob '+bytes.length+'\0')
  const input=new Uint8Array(header.length+bytes.length)
  input.set(header)
  input.set(bytes,header.length)
  const hash=await globalThis.crypto.subtle.digest(algorithm,input)
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}

// Only try recorded positions after the complete current file matched the
// post-image object. Check hunk text, context and both coordinate systems.
function earlierBlob(edit,current) {
  const raw=kmLines(current)
  const parts=[]
  let end=0, delta=0
  const priorCRLF=edit.blocks[0].priorCRLF
  for (const h of edit.blocks) {
    const next=h.j+h.now.length
    if (h.j<end || next>raw.length || h.i!==h.j+delta) return
    const start=h.j-h.left.length
    if (start<0 || next+h.right.length>raw.length) return
    if (![...h.left,...h.now,...h.right].every((line,i)=>asLF(raw[start+i])===line)) return
    const previous=h.old.join('')
    parts.push(raw.slice(end,h.j).join(''),priorCRLF?previous.replaceAll('\n','\r\n'):previous)
    end=next
    delta+=h.old.length-h.now.length
  }
  parts.push(raw.slice(end).join(''))
  const text=parts.join('')
  if (checkedText(text)) return text
}

// No Git command, disk access or network lookup. Other providers and partial
// IDs use the baseline conservative context matcher. A reload starts afresh.
export async function prepareGitEvidence(session,files) {
  if (session.source!=='Git patch') return
  for (const turn of session.turns) for (const edit of turn.edits) {
    if (!edit.gitObjects || !edit.blocks) continue
    delete edit.before
    delete edit.after
    delete edit.indexStatus
    const current=files.get(edit.path)
    if (typeof current!=='string') continue
    const [beforeId,afterId]=edit.gitObjects
    const algorithm=beforeId.length===40?'SHA-1':'SHA-256'
    try {
      const actual=await gitBlob(current,algorithm)
      if (actual===beforeId) { edit.indexStatus='already';continue }
      let result=current
      if (actual!==afterId) {
        if (!checkedText(edit.contextResult) || await gitBlob(edit.contextResult,algorithm)!==afterId) {
          edit.indexStatus='different'
          continue
        }
        result=edit.contextResult
      }
      const before=earlierBlob(edit,result)
      if (before===undefined || await gitBlob(before,algorithm)!==beforeId) {
        edit.indexStatus='inconsistent'
        continue
      }
      edit.before=before
      edit.after=result
      edit.indexStatus=actual===afterId?'matched':'wholeDiff'
    } catch {
      // Some embedded browsers do not provide Web Crypto in local documents.
      edit.indexStatus='unavailable'
    }
  }
}
