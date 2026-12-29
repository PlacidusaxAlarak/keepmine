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
  return { blocks, groups }
}

function gitPath(line, prefix) {
  const path = line.slice(4).replace(/\r$/, '').split('\t')[0]
  if (path === '/dev/null') return null
  const clean = path.startsWith(prefix) ? path.slice(2) : path
  if (!safePath(clean)) throw new Error('unsafe')
  return clean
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
    const header = lines.findIndex((s, i) => s.startsWith('--- ') && lines[i + 1]?.startsWith('+++ '))
    if (header < 0 || lines.slice(0, header).some(s => !/^(diff --git |index |new file mode |deleted file mode |$)/.test(s)))
      throw new Error('badPatch')
    const oldPath = gitPath(lines[header], 'a/'), newPath = gitPath(lines[header + 1], 'b/')
    if (oldPath && newPath && oldPath !== newPath || !oldPath && !newPath) throw new Error('unsafe')
    const path = oldPath || newPath
    const { groups, blocks } = parseHunks(lines.slice(header + 2).join('\n'))
    if (!oldPath) edits.push({ path, before: null, after: completeFile(groups, '+') })
    else if (!newPath) edits.push({ path, before: completeFile(groups, '-'), after: null })
    else edits.push({ path, blocks })
  }
  if (!edits.length || new Set(edits.map(e => e.path)).size !== edits.length) throw new Error('badPatch')
  return edits
}
