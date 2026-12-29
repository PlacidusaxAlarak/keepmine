import { safePath, checkedText } from './common.mjs'

// Preserve the grouping of the *recorded* patch instead of diffing the
// reconstructed snippets. Header line numbers are hints, never enough to undo.
export function parseHunks(text) {
  if (!checkedText(text)) throw new Error('textLimit')
  const lines = text.split('\n')
  if (lines.at(-1) === '') lines.pop()
  const groups = []
  let h = null
  for (const raw of lines) {
    const header = /^@@ -(\d{1,8})(?:,(\d{1,8}))? \+(\d{1,8})(?:,(\d{1,8}))? @@/.exec(raw)
    if (header) {
      const oldCount = +(header[2] ?? 1), newCount = +(header[4] ?? 1)
      const i = +header[1] - (oldCount ? 1 : 0)
      const j = +header[3] - (newCount ? 1 : 0)
      const prev = groups.at(-1)
      if (i < 0 || j < 0 || prev && (i < prev.i + prev.oldCount || j < prev.j + prev.newCount))
        throw new Error('badPatch')
      h = { i, j, oldCount, newCount, rows: [] }
      groups.push(h)
    } else if (!h) {
      if (!/^(?:--- |\+\+\+ |diff --git |index |$)/.test(raw)) throw new Error('badPatch')
    } else if (raw.startsWith('\\ No newline at end of file')) {
      const last = h.rows.at(-1)
      if (!last || !last.line.endsWith('\n')) throw new Error('badPatch')
      last.line = last.line.slice(0, -1)
    } else if (/^[ +\-]/.test(raw)) {
      h.rows.push({ tag: raw[0], line: raw.slice(1).replace(/\r$/, '') + '\n', crlf: raw.endsWith('\r') })
    } else throw new Error('badPatch')
  }
  const blocks = []
  for (const group of groups) {
    const { rows } = group
    let i = group.i, j = group.j
    for (let p = 0; p < rows.length;) {
      if (rows[p].tag === ' ') { i++; j++; p++; continue }
      const start = p, old = [], now = [], left = [], right = []
      while (p < rows.length && rows[p].tag !== ' ') {
        const row = rows[p++]
        if (row.tag === '-') old.push(row.line)
        else now.push(row.line)
      }
      for (let x = start - 1; x >= 0 && rows[x].tag === ' ' && left.length < 3; x--) left.unshift(rows[x].line)
      for (let x = p; x < rows.length && rows[x].tag === ' ' && right.length < 3; x++) right.push(rows[x].line)
      blocks.push({ i, j, old, now, left, right })
      i += old.length; j += now.length
    }
    if (i !== group.i + group.oldCount || j !== group.j + group.newCount) throw new Error('badPatch')
  }
  if (!blocks.length || blocks.length > 1000) throw new Error('badPatch')
  const oldEndings=new Set(), newEndings=new Set()
  for (const g of groups) for (const r of g.rows) {
    if (!r.line.endsWith('\n')) continue
    if (r.tag!=='+') oldEndings.add(r.crlf)
    if (r.tag!=='-') newEndings.add(r.crlf)
  }
  if (oldEndings.size>1 || newEndings.size>1) throw new Error('lineEnding')
  if (oldEndings.has(true)) blocks[0].priorCRLF=true
  return { blocks, groups }
}

// With core.quotePath enabled, Git represents non-ASCII UTF-8 bytes with
// three-digit octal escapes. Only accept high bytes here. Escaped control
// characters, separators and platform-specific path syntax remain blocked.
function readGitName(raw) {
  if (raw.length>16384) throw new Error('unsafe')
  if (!raw.startsWith('"')) return raw
  if (!raw.endsWith('"') || raw.length<3) throw new Error('badPatch')
  const name=raw.slice(1,-1)
  if (/["\x00-\x1f]|\\(?![23][0-7]{2})/.test(name)) throw new Error('unsafe')
  return name.replace(/(?:\\[23][0-7]{2})+/g,sequence=>{
    const bytes=new Uint8Array(sequence.length/4)
    for(let i=0;i<bytes.length;i++) bytes[i]=Number.parseInt(sequence.slice(i*4+1,i*4+4),8)
    try { return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes) }
    catch { throw new Error('unsafe') }
  })
}
function gitPath(line, prefix) {
  const path = readGitName(line.slice(4).replace(/\r$/, '').split('\t')[0])
  if (path === '/dev/null') return null
  const clean = path.startsWith(prefix) ? path.slice(2) : path
  if (!safePath(clean)) throw new Error('unsafe')
  return clean
}

function gitHeader(line) {
  if (!line.startsWith('diff --git ')) return null
  const pair=line.slice(11).replace(/\r$/,'')
  // For a same-path diff the two labels are equal length, even when
  // filenames contain spaces or literal " b/" components.
  const mid=(pair.length-1)/2
  if (!Number.isInteger(mid) || pair[mid]!==' ') throw new Error('unsupportedPatch')
  const from=readGitName(pair.slice(0,mid)), to=readGitName(pair.slice(mid+1))
  if (!from.startsWith('a/') || !to.startsWith('b/') || from.slice(2)!==to.slice(2))
    throw new Error('unsupportedPatch')
  if (!safePath(from.slice(2))) throw new Error('unsafe')
  return from.slice(2)
}

function completeFile(groups, sign) {
  const g = groups[0]
  if (groups.length !== 1 || g.i !== 0 || g.j !== 0 || g.rows.some(r => r.tag !== sign))
    throw new Error('badPatch')
  return g.rows.map(r => r.crlf ? r.line.replace(/\n$/, '\r\n') : r.line).join('')
}

export function parseGitPatch(text) {
  if (typeof text !== 'string' || text.length > 4_194_304) throw new Error('textLimit')
  // Split on git headers only. An actual deleted line can begin with "---".
  if (/^(?:GIT binary patch|Binary files |old mode |new mode |rename (?:to|from)|copy (?:to|from)|similarity index |diff --cc |diff --combined )/m.test(text) ||
      /^(?:new file mode|deleted file mode) (?!100644)|^index .* (?:120000|160000)$/m.test(text))
    throw new Error('unsupportedPatch')
  const parts = text.split(/^(?=diff --git )/m)
  const edits = []
  for (const part of parts) {
    if (!part.trim()) continue
    const lines = part.split('\n')
    const expected=gitHeader(lines[0])
    const header = lines.findIndex((s, i) => s.startsWith('--- ') && lines[i + 1]?.startsWith('+++ '))
    // Git emits only a mode and an index header for an empty regular file.
    // A truncated patch can contain a mode line without data. Require
    // Git's empty-blob index entry for the selected object format.
    if (expected && header<0) {
      const meta=lines.slice(1).map(s=>s.replace(/\r$/,'')).filter(Boolean)
      const create=meta[0]==='new file mode 100644'
      if (meta.length!==2 || !create && meta[0]!=='deleted file mode 100644')
        throw new Error('badPatch')
      const index=/^index ([0-9a-f]{7,64})\.\.([0-9a-f]{7,64})$/.exec(meta[1])
      const empty=['e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
        '473a0f4c3be8a93681a267e3b1e9a7dcda1185436fe141f7749120a303721813']
      if (!index || !/^0+$/.test(index[create?1:2]) || !empty.some(blob=>blob.startsWith(index[create?2:1])))
        throw new Error('badPatch')
      edits.push(create ? {path:expected,before:null,after:''} : {path:expected,before:'',after:null})
      continue
    }
    if (header < 0 || lines.slice(0, header).some(s => !/^(diff --git |index |new file mode |deleted file mode |$)/.test(s)))
      throw new Error('badPatch')
    const oldPath = gitPath(lines[header], 'a/'), newPath = gitPath(lines[header + 1], 'b/')
    if (oldPath && newPath && oldPath !== newPath || !oldPath && !newPath) throw new Error('unsafe')
    const path = oldPath || newPath
    if (expected && expected!==path) throw new Error('badPatch')
    if (lines.slice(0,header).some(s=>s.startsWith('new file mode ') && oldPath ||
        s.startsWith('deleted file mode ') && newPath)) throw new Error('badPatch')
    const { groups, blocks } = parseHunks(lines.slice(header + 2).join('\n'))
    if (!oldPath) edits.push({ path, before: null, after: completeFile(groups, '+') })
    else if (!newPath) edits.push({ path, before: completeFile(groups, '-'), after: null })
    else {
      const indexes=lines.slice(0,header).filter(s=>s.startsWith('index '))
      if (indexes.length>1) throw new Error('badPatch')
      const ids=/^index ([0-9a-f]{40}|[0-9a-f]{64})\.\.([0-9a-f]{40}|[0-9a-f]{64})(?: 100(?:644|755))?\r?$/.exec(indexes[0] || '')
      if (ids && ids[1].length===ids[2].length) {
        const edit={path,blocks,gitObjects:[ids[1],ids[2]]}
        // A single hunk starting at zero may contain the complete file.
        // This is only a candidate until the result and original IDs match.
        if (groups.length===1 && !groups[0].i && !groups[0].j) {
          edit.contextResult=groups[0].rows.filter(r=>r.tag!=='-')
            .map(r=>r.crlf?r.line.replace(/\n$/,'\r\n'):r.line).join('')
        }
        edits.push(edit)
      } else edits.push({path,blocks})
    }
  }
  if (!edits.length || new Set(edits.map(e => e.path)).size !== edits.length) throw new Error('badPatch')
  return edits
}
