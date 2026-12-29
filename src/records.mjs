import { limits } from './common.mjs'

// Incrementally decode JSONL by physical record. Never parse a suffix of a
// skipped, oversized line, even if that suffix looks like another JSON value.
export function jsonLines(record,warn) {
  let lineNo = 0, tail = '', oversized = false
  function acceptLine() {
    if (++lineNo > limits.events) throw new Error('logLimit')
    const raw = tail.trim()
    tail = ''
    if (oversized) { oversized = false; return }
    if (!raw) return
    let row
    try { row = JSON.parse(raw) } catch { warn('broken'); return }
    record(row, lineNo)
  }
  function push(chunk) {
    let start = 0
    while (start < chunk.length) {
      const n = chunk.indexOf('\n', start)
      const end = n < 0 ? chunk.length : n
      if (!oversized) {
        if (tail.length + end - start > limits.row) { oversized = true; tail = ''; warn('large') }
        else tail += chunk.slice(start, end)
      }
      if (n < 0) return
      acceptLine()
      start = n + 1
    }
  }
  function finish() {
    if (tail || oversized) acceptLine()
  }
  return { push, finish }
}
