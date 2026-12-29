import { checkedText, limits, safePath, uniquePaths } from './common.mjs'
import { asLF, blocksFromText, differences, filePatch, fileStyle, kmLines } from './diff.mjs'

// KMP returns the only exact match. -1 means absent and -2 ambiguous.
// Do not "break ties" with recorded line numbers: a later edit may have moved it.
function uniqueMatch(haystack, needle) {
  if (!needle.length || haystack.length < needle.length) return -1
  const fail = new Int32Array(needle.length)
  for (let i = 1, p = 0; i < needle.length; i++) {
    while (p && needle[i] !== needle[p]) p = fail[p - 1]
    if (needle[i] === needle[p]) p++
    fail[i] = p
  }
  let found = -1
  for (let i = 0, p = 0; i < haystack.length; i++) {
    while (p && haystack[i] !== needle[p]) p = fail[p - 1]
    if (haystack[i] === needle[p]) p++
    if (p === needle.length) {
      if (found >= 0) return -2
      found = i - needle.length + 1
      p = fail[p - 1]
    }
  }
  return found
}

function anchored(lines, h, body) {
  const match = uniqueMatch(lines, h.left.concat(body, h.right))
  return match < 0 ? match : match + h.left.length
}

// A later edit can hide one of two identical post-images. With a partial
// patch we cannot distinguish that from the remaining, unrelated copy.
// Look for repeated context even when the lines *inside* it now differ.
function repeatedContext(lines, h) {
  if (!h.left.length && !h.right.length) return false
  let count = 0
  for (let i = h.left.length; i + h.now.length + h.right.length <= lines.length; i++) {
    if (!h.left.every((s,k) => lines[i - h.left.length + k] === s)) continue
    if (!h.right.every((s,k) => lines[i + h.now.length + k] === s)) continue
    if (++count > 1) return true
  }
  return false
}

// Translate a span on the post-agent version to today's file. Treat insertions
// *inside* the span, and writes at a deleted gap, as conflicts.
function mappedPosition(h, later) {
  const start = h.j, end = start + h.now.length
  let shift = 0
  for (const m of later) {
    const right = m.i + m.old.length
    if (start === end && m.i <= start && right >= start) return -1
    if (right <= start) shift += m.now.length - m.old.length
    else if (m.i < end) return -1
  }
  return start + shift
}

function locate(h, lines, later) {
  if (later && !later.length) return { pos: h.j }
  const pos = anchored(lines, h, h.now)
  const restored = anchored(lines, h, h.old)
  if (pos === -2) return { reason: 'ambiguous' }
  if (restored >= 0 && pos < 0) return { reason: 'already' }
  if (later) {
    const mapped = mappedPosition(h, later)
    if (mapped < 0) return { reason: 'overlap' }
    if (pos >= 0) return mapped === pos ? { pos } : { reason: 'ambiguous' }
    // A neighbour changed, but the complete recorded file still provides a
    // base for a three-way check. Also require unique, identical changed lines.
    if (h.now.length && uniqueMatch(lines, h.now) === mapped) return { pos: mapped }
    return { reason: 'overlap' }
  }
  if (pos < 0) return { reason: 'overlap' }
  if (repeatedContext(lines,h)) return { reason: 'ambiguous' }
  if (!h.left.length && !h.right.length && !(pos === 0 && lines.length === h.now.length && h.j === 0))
    return { reason: 'noContext' }
  if (!h.now.length && (!h.left.length || !h.right.length)) return { reason: 'noContext' }
  if (restored >= 0 && restored !== pos) return { reason: 'ambiguous' }
  // A deletion must not insert a second copy of the same removed text.
  if (!h.now.length && uniqueMatch(lines, h.old) !== -1) return { reason: 'ambiguous' }
  return { pos }
}

function action(id, line, h, reason, selected, pos) {
  return { id, line, block: h, reason, selected: !reason && selected, pos }
}

function reverseStep(edit, live, skip, remove, budget) {
  const key = edit.id + ':0'
  const whole = (reason, proposed = live) => {
    const h = { old: kmLines(asLF(edit.before || '')), now: kmLines(asLF(edit.after || '')), i: 0, j: 0 }
    const selected = !skip.has(key) && !reason
    return { text: selected ? proposed : live, actions: [action(key, edit.line, h, reason, selected, 0)] }
  }
  if (edit.before === null) {
    if (live === undefined) return whole('unloaded')
    if (live === null) return whole('already')
    if (live !== edit.after) return whole('changedCreation')
    if (!remove.has(key)) return whole('held')
    return whole('', null)
  }
  if (edit.after === null) {
    if (live === null) return whole('', edit.before)
    return whole(live === undefined ? 'unloaded' : live === edit.before ? 'already' : 'recreated')
  }
  const full = edit.before !== undefined && edit.after !== undefined
  const blocks = full ? blocksFromText(edit.before, edit.after) : edit.blocks
  const stop = reason => ({ text: live, actions: blocks.map((h, i) =>
    action(edit.id + ':' + i, edit.line, h, reason, false)) })
  if (!blocks?.length) return whole('lineEnding')
  if (blocks.length > 1000) return whole('complex')
  if (live === undefined || live === null) return stop(live === null ? 'missing' : 'unloaded')
  if (full && asLF(live) === asLF(edit.before)) return stop('already')
  const style = fileStyle(live)
  if (!style || full && (!fileStyle(edit.before) || !fileStyle(edit.after))) return stop('lineEnding')
  const lines = kmLines(asLF(live))
  // Bound scan work even with many tiny overlapping hunks in hostile logs.
  const same = full && asLF(live) === asLF(edit.after)
  budget.units -= lines.length * (same ? 1 : blocks.length)
  if (budget.units < 0) return stop('complex')
  const later = full ? (same ? [] : differences(kmLines(asLF(edit.after)), lines)) : null
  const actions = blocks.map((h, i) => {
    const id = edit.id + ':' + i
    const { pos, reason = '' } = locate(h, lines, later)
    return action(id, edit.line, h, reason, !skip.has(id), pos)
  })
  const usable = actions.filter(a => !a.reason)
  // Out-of-order hunks indicate a refactor or a forged/invalid patch.
  for (let i = 1; i < usable.length; i++) {
    const prev = usable[i - 1]
    if (prev.pos >= usable[i].pos || prev.pos + prev.block.now.length > usable[i].pos) return stop('ambiguous')
  }
  let end = 0
  const chunks = []
  for (const a of usable) {
    if (!a.selected) continue
    chunks.push(lines.slice(end, a.pos).join(''), a.block.old.join(''))
    end = a.pos + a.block.now.length
  }
  chunks.push(lines.slice(end).join(''))
  let out = ''
  for (const chunk of chunks) {
    if (chunk && out && !out.endsWith('\n')) return stop('overlap')
    out += chunk
  }
  if (style === '\r\n') out = out.replaceAll('\n', '\r\n')
  if (!checkedText(out)) return stop('complex')
  return { text: out, actions }
}

// files.get(path): string = actual bytes decoded as UTF-8, null = confirmed
// missing, undefined = not loaded. Never infer absence from a missing upload.
export function planTurn(turn, files, { skip = new Set(), remove = new Set() } = {}) {
  const grouped = new Map(), budget = { units: 8_000_000 }
  for (const edit of turn.edits) {
    if (!safePath(edit.path)) throw new Error('unsafe')
    if (!grouped.has(edit.path)) grouped.set(edit.path, [])
    grouped.get(edit.path).push(edit)
  }
  if (uniquePaths(grouped.keys()).size) throw new Error('collision')
  const output = []
  for (const [path, edits] of grouped) {
    const current = files.get(path)
    if (current != null && !checkedText(current)) throw new Error('textLimit')
    if (edits.length > limits.editsPerFile) throw new Error('logLimit')
    let proposed = current
    const actions = []
    // Reverse chronologically so A→B→C in one turn unwinds C→B→A.
    for (let i = edits.length - 1; i >= 0; i--) {
      const step = reverseStep(edits[i], proposed, skip, remove, budget)
      proposed = step.text
      actions.unshift(...step.actions)
    }
    const patch = current !== proposed ? filePatch(path, current, proposed) : ''
    output.push({ path, current, proposed, edits, actions, patch })
  }
  const all = output.flatMap(f => f.actions)
  return {
    files: output, patch: output.map(f => f.patch).join(''),
    changed: output.filter(f => f.patch).length,
    selected: all.filter(a => a.selected).length,
    available: all.filter(a => !a.reason).length,
    blocked: all.filter(a => a.reason && a.reason !== 'already').length,
    already: all.filter(a => a.reason === 'already').length
  }
}
