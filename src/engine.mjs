import { checkedText, limits, safePath, uniquePaths } from './common.mjs'
import { asLF, blocksFromText, differences, filePatch, fileStyle, kmLines, patchCounts } from './diff.mjs'
import { followingRecords, laterRanges, laterWriter, shiftLaterRanges } from './following.mjs'

// KMP returns the only exact match. -1 means absent and -2 ambiguous.
// Do not "break ties" with recorded line numbers: a later edit may have moved it.
function uniqueMatch(haystack, needle, positions) {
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
      if (found >= 0 && !positions) return -2
      found = i - needle.length + 1
      if (positions && positions.push(found) > limits.operations) return -2
      p = fail[p - 1]
    }
  }
  return found
}

function anchored(lines, h, body) {
  const match = uniqueMatch(lines, h.left.concat(body, h.right))
  return match < 0 ? match : match + h.left.length
}

// All plausible matches can signal a later write. Only withhold an
// inverse with this information. Never use it to authorize a change.
function laterPositions(lines, h) {
  const positions = []
  uniqueMatch(lines, h.left.concat(h.now,h.right), positions)
  if (positions.length) return positions.map(i=>i+h.left.length)
  if (h.now.length) uniqueMatch(lines, h.now, positions)
  return positions
}

// A later edit can hide a twin by changing even one context anchor. With
// a full base, allow an anchor known to repeat in that base if the opposite
// side is still unique. A partial patch has no such guarantee.
function repeatedContext(lines, h, recorded) {
  const repeated=side=>side.length>0 && uniqueMatch(lines,side)===-2
  const left=repeated(h.left),right=repeated(h.right)
  if (left && right || !recorded) return left || right
  if (left && (!h.right.length || uniqueMatch(recorded,h.left)!==-2)) return true
  return right && (!h.left.length || uniqueMatch(recorded,h.right)!==-2)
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

// If all later edits inserted lines absent from *both* recorded versions,
// removing just those novel lines from the comparison yields a unique
// alignment. Never drop them from the actual file. Still guard overlaps.
function onlyNovelInsertions(later,recorded,before) {
  if (!later?.length || later.some(m=>m.old.length)) return false
  const known=new Set(recorded)
  for (const line of kmLines(asLF(before))) known.add(line)
  return later.every(m=>m.now.every(line=>!known.has(line)))
}

function locate(h, lines, later, recorded,novel) {
  if (later && !later.length) return { pos: h.j }
  if (novel) {
    const pos=mappedPosition(h,later)
    return pos<0 ? {reason:'overlap'} : {pos}
  }
  const pos = anchored(lines, h, h.now)
  const restored = anchored(lines, h, h.old)
  if (pos === -2) return { reason: 'ambiguous' }
  if (restored >= 0 && pos < 0) {
    // The earlier text (or an empty gap) may be present somewhere else.
    // For a complete base, require evidence at this exact changed span.
    if (later) {
      const exact=later.some(m=>m.i===h.j && m.j===restored &&
        m.old.length===h.now.length && m.now.length===h.old.length &&
        m.now.every((line,i)=>line===h.old[i]))
      if (!exact) return {reason:mappedPosition(h,later)<0?'overlap':'ambiguous'}
    } else if (repeatedContext(lines,h,null) || !h.old.length && (!h.left.length || !h.right.length))
      return {reason:'ambiguous'}
    return { reason: 'already' }
  }
  if (pos >= 0 && repeatedContext(lines, h, recorded)) return { reason: 'ambiguous' }
  // Text may have been restored in a different location. Re-inserting it
  // can silently duplicate a helper, import or entire paragraph.
  if (!h.now.length && uniqueMatch(lines, h.old) !== -1) return { reason: 'ambiguous' }
  if (later) {
    if (anchored(recorded, h, h.now) !== h.j) return { reason: 'ambiguous' }
    if (h.old.length && uniqueMatch(lines, h.old) !== -1 && uniqueMatch(recorded, h.old) === -1)
      return { reason: 'ambiguous' }
    const mapped = mappedPosition(h, later)
    if (mapped < 0) return { reason: 'overlap' }
    if (pos >= 0) return mapped === pos ? { pos } : { reason: 'ambiguous' }
    // A neighbour changed, but the complete recorded file still provides a
    // base for a three-way check. Also require unique, identical changed lines.
    if (h.now.length && uniqueMatch(lines, h.now) === mapped && uniqueMatch(recorded, h.now) === h.j)
      return { pos: mapped }
    return { reason: 'overlap' }
  }
  if (pos < 0) return { reason: 'overlap' }
  if (!h.left.length && !h.right.length && !(pos === 0 && lines.length === h.now.length && h.j === 0))
    return { reason: 'noContext' }
  if (!h.now.length && (!h.left.length || !h.right.length)) return { reason: 'noContext' }
  if (restored >= 0 && restored !== pos) return { reason: 'ambiguous' }
  return { pos }
}

function action(id, line, h, reason, selected, pos) {
  return { id, line, block: h, reason, selected: !reason && selected, pos }
}

// For display only. Never use an approximate location to produce a patch.
// Both exact anchors must be unique and ordered in the actual current file.
function betweenAnchors(lines, h) {
  if (!h.left.length || !h.right.length) return
  const left = uniqueMatch(lines,h.left)
  const end = uniqueMatch(lines,h.right)
  const start = left + h.left.length
  if (left < 0 || end < start || end - start > 100) return
  return { start, lines:lines.slice(start,end) }
}

// The three surrounding lines shown in a patch can themselves have been
// edited later. Show their live text and flag dependencies for human review,
// even if none of those lines would be removed. A deletion leaves a gap.
function nearbyChanges(lines, later, start, size) {
  const end = start + size, left = Math.max(0, start - 3), right = Math.min(lines.length, end + 3)
  let close = false
  const marked = new Set()
  for (const m of later) {
    const a = m.j, b = a + m.now.length
    if (b <= start - 3 || a >= end + 3) continue
    close = true
    for (let i = Math.max(a, left); i < Math.min(b, right); i++) marked.add(i)
  }
  if (!close) return
  const rows = (from, to) => lines.slice(from, to).map((line, i) => ({ line, later: marked.has(from+i) }))
  return { left: rows(left, start), right: rows(end, right), highlighted: marked.size > 0 }
}

function reverseStep(edit, live, skip, remove, budget, guard) {
  const key = edit.id + ':0'
  const whole = (reason, proposed = live) => {
    const h = { old: kmLines(asLF(edit.before || '')), now: kmLines(asLF(edit.after || '')), i: 0, j: 0 }
    const selected = !skip.has(key) && !reason
    return { text: selected ? proposed : live, actions: [action(key, edit.line, h, reason, selected, 0)] }
  }
  if (edit.unverifiedAdd) return whole('unverifiedAdd')
  if (guard?.reason) {
    const actions = edit.blocks?.length ?
      edit.blocks.map((h,i)=>action(edit.id+':'+i, edit.line, h, guard.reason, false)) :
      whole(guard.reason).actions
    if (guard.by) for (const a of actions) a.protectedBy = guard.by
    return { text:live, actions }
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
  if (edit.indexStatus==='inconsistent') return stop('inconsistentGit')
  if (edit.indexStatus==='already') return stop('already')
  if (blocks.length > 1000) return whole('complex')
  if (guard?.spans.length) {
    budget.history -= 2 * blocks.length * guard.spans.length
    if (budget.history < 0) return stop('historyLimit')
  }
  if (live === undefined || live === null) return stop(live === null ? 'missing' : 'unloaded')
  if (full && asLF(live) === asLF(edit.before)) return stop('already')
  let style = fileStyle(live)
  if (!style || full && (!fileStyle(edit.before) || !fileStyle(edit.after))) return stop('lineEnding')
  if (!live.includes('\n')) {
    // A shortened file may no longer have a single terminator to inspect.
    // Use earlier evidence instead of guessing LF for every platform.
    if (full) style=fileStyle(edit.before)
    else if (blocks[0].priorCRLF) style='\r\n'
  }
  const lines = kmLines(asLF(live))
  // Bound scan work even with many tiny overlapping hunks in hostile logs.
  const same = full && asLF(live) === asLF(edit.after)
  const recorded = full && !same ? kmLines(asLF(edit.after)) : null
  budget.units -= Math.max(lines.length, recorded?.length || 0) * (same ? 1 : blocks.length)
  if (budget.units < 0) return stop('complex')
  const later = full ? (same ? [] : differences(recorded, lines)) : null
  const novel=onlyNovelInsertions(later,recorded,edit.before)
  const actions = blocks.map((h, i) => {
    const id = edit.id + ':' + i
    const { pos, reason = '' } = locate(h, lines, later, recorded,novel)
    const by = !reason && guard && laterWriter(guard.spans, pos, h.now.length)
    if (by) return { ...action(id, edit.line, h, 'laterWrite', false, pos), protectedBy:by }
    const a = action(id, edit.line, h, reason, !skip.has(id), pos)
    if (!reason && later?.length) {
      const context = nearbyChanges(lines, later, pos, h.now.length)
      if (context) { a.nearby = true; a.context = context }
    }
    if (reason === 'overlap') a.excerpt = betweenAnchors(lines,h)
    return a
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
  if (full && live===edit.after && actions.every(a=>a.selected)) out=edit.before
  if (!checkedText(out)) return stop('complex')
  return { text: out, actions }
}

// files.get(path): string = actual bytes decoded as UTF-8, null = confirmed
// missing, undefined = not loaded. Never infer absence from a missing upload.
export function planTurn(turn, files, { skip = new Set(), remove = new Set(), unreadable = new Set(), session } = {}) {
  const grouped = new Map(), budget = { units: 8_000_000, history: 8_000_000 }
  for (const edit of turn.edits) {
    if (!safePath(edit.path)) throw new Error('unsafe')
    if (!grouped.has(edit.path)) grouped.set(edit.path, [])
    grouped.get(edit.path).push(edit)
  }
  if (uniquePaths(grouped.keys()).size) throw new Error('collision')
  const later = followingRecords(session,turn,grouped)
  const output = []
  for (const [path, edits] of grouped) {
    const current = unreadable.has(path) ? undefined : files.get(path)
    if (current != null && !checkedText(current)) throw new Error('textLimit')
    if (edits.length > limits.editsPerFile) {
      const first=edits[0]
      const blocked = action(first.id+':0',first.line,{ old:[], now:[] },'complex',false)
      output.push({ path, current, proposed:current, edits, actions:[blocked], patch:'', ...patchCounts('') })
      continue
    }
    let proposed = current, separated = false
    const actions = []
    const guard = laterRanges(later.get(path), edits, current, budget, laterPositions)
    // Reverse chronologically so A→B→C in one turn unwinds C→B→A.
    for (let i = edits.length - 1; i >= 0; i--) {
      const edit = edits[i]
      // A recreated file can share lines with the earlier file at this path.
      // Do not apply old edits across a held creation or replacement.
      const step = reverseStep(edit, separated ? undefined : proposed, skip, remove, budget, guard)
      if (i > 0 && guard?.spans?.length && step.text !== proposed && !separated)
        shiftLaterRanges(guard.spans, step.actions)
      // A later write may already have been unwound to an intermediate state.
      // Such an excerpt would be misleading if labelled as the current file.
      if (proposed !== current) for (const a of step.actions) {
        delete a.excerpt
        delete a.context
      }
      if (separated) for (const a of step.actions) a.reason = 'boundary'
      if (unreadable.has(path)) for (const a of step.actions) a.reason = 'readFailed'
      if (!separated) proposed = step.text
      if (edit.unverifiedAdd || (edit.before === null || edit.after === null) &&
          !step.actions[0].selected && step.actions[0].reason !== 'already') separated = true
      actions.unshift(...step.actions)
    }
    const patch = current !== proposed ? filePatch(path, current, proposed) : ''
    output.push({ path, current, proposed, edits, actions, patch, ...patchCounts(patch),
      ...(guard ? { laterTurns:guard.turns } : {}) })
  }
  const all = output.flatMap(f => f.actions)
  return {
    files: output, patch: output.map(f => f.patch).join(''),
    changed: output.filter(f => f.patch).length,
    selected: all.filter(a => a.selected).length,
    nearby: all.filter(a => a.selected && a.nearby).length,
    available: all.filter(a => !a.reason).length,
    blocked: all.filter(a => a.reason && a.reason !== 'already').length,
    already: all.filter(a => a.reason === 'already').length
  }
}
