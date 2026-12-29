import { asLF, blocksFromText, kmLines } from './diff.mjs'
import { limits } from './common.mjs'

// IDs are the parser's monotonic receipt numbers within ONE log. A later
// request can finish first. Never infer a shared order across sessions from
// timestamps, turn numbers, mtimes or matching filenames.
export function followingRecords(session, turn, grouped) {
  const later = new Map()
  if (!session || session.turns.length < 2) return later
  for (const other of session.turns) {
    if (other === turn || other.number === turn.number) continue
    for (const edit of other.edits) {
      const first = grouped.get(edit.path)?.[0]
      if (!first || edit.id <= first.id) continue
      if (!later.has(edit.path)) later.set(edit.path, [])
      later.get(edit.path).push({ edit, turn: other.number })
    }
  }
  for (const entries of later.values()) entries.sort((a,b) => b.edit.id - a.edit.id)
  return later
}

const lifecycle = e => e.unverifiedAdd || e.before === null || e.after === null

// A later receipt can only withhold an edit. It can never authorize a new
// one or supply missing current text. Returned coordinates start in the
// current file. Move them as preceding edits unwind within the chosen turn.
export function laterRanges(entries, edits, current, budget, positions) {
  if (!entries?.length) return
  const turns = [...new Set(entries.map(x => x.turn))]
  const stop = (reason, by) => ({turns, reason, by})
  const mixed = entries.find(x => x.edit.id < edits.at(-1).id)
  if (mixed) return stop('interleaved', mixed.turn)
  const replaced = entries.find(x => lifecycle(x.edit))
  if (replaced || edits.some(lifecycle)) return stop('laterPath', (replaced || entries[0]).turn)
  if (entries.length > limits.editsPerFile) return stop('historyLimit')
  const spans = []
  if (typeof current === 'string') {
    const text = asLF(current), lines = kmLines(text)
    for (const { edit, turn } of entries) {
      const full = typeof edit.before === 'string' && typeof edit.after === 'string'
      const blocks = full ? blocksFromText(edit.before, edit.after) : edit.blocks
      const exact = full && asLF(edit.after) === text
      budget.history -= lines.length * (exact ? 1 : blocks?.length || 1)
      if (budget.history < 0 || !blocks || blocks.length > 1000) return stop('historyLimit')
      for (const h of blocks) {
        const matches = exact ? [h.j] : positions(lines,h)
        if (spans.length + matches.length > limits.operations) return stop('historyLimit')
        for (const from of matches) spans.push({from, to:from+h.now.length, turn})
      }
    }
  }
  return { turns, spans }
}

// Row indices are half-open. A gap has no rows, so protect its actual
// boundary as well. Ordinary adjacent nonempty spans remain independent.
export function laterWriter(spans, from, length) {
  const to = from + length
  for (const s of spans) {
    const gap = !length || s.from === s.to
    if (gap ? from <= s.to && s.from <= to : from < s.to && s.from < to) return s.turn
  }
}

export function shiftLaterRanges(spans, actions) {
  for (const span of spans) {
    let shift = 0
    for (const a of actions) {
      if (a.selected && a.pos + a.block.now.length <= span.from)
        shift += a.block.old.length - a.block.now.length
    }
    span.from += shift
    span.to += shift
  }
}
