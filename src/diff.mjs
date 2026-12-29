// Lines own their terminators. A missing last newline is observable in both
// directions. The display normalizes CRLF, patch output always uses raw bytes.
export function kmLines(s) {
  return s.match(/[^\n]*\n|[^\n]+$/g) || []
}

export function asLF(s) { return s.replaceAll('\r\n', '\n') }

export function fileStyle(text) {
  const crlf = text.includes('\r\n')
  if (crlf && /(^|[^\r])\n/.test(text) || /\r(?!\n)/.test(text)) return null
  return crlf ? '\r\n' : '\n'
}

// LCS on the changed middle only. Bound the matrix, even for hostile input.
// In a large middle, unique lines and their longest increasing subsequence
// split the problem. An unsplittable middle becomes one indivisible change.
export function differences(a, b) {
  const result = []
  let budget = 4_000_000
  function walk(i, endA, j, endB, depth) {
    while (i < endA && j < endB && a[i] === b[j]) { i++; j++ }
    while (i < endA && j < endB && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
    const n = endA - i, m = endB - j
    if (!n && !m) return
    const one = () => result.push({ i, j, old: a.slice(i, endA), now: b.slice(j, endB) })
    if (!n || !m) return one()
    const size = (n + 1) * (m + 1)
    if (size > Math.min(budget, 1_000_000)) {
      if (depth > 10) return one()
      const anchors = uniqueAnchors(a, i, endA, b, j, endB)
      if (!anchors.length) return one()
      for (const [x, y] of anchors) {
        walk(i, x, j, y, depth + 1)
        i = x + 1; j = y + 1
      }
      return walk(i, endA, j, endB, depth + 1)
    }
    budget -= size
    const stride = m + 1
    const lcs = new Uint32Array(size)
    for (let u = n - 1; u >= 0; u--) {
      for (let v = m - 1; v >= 0; v--) {
        const p = u * stride + v
        lcs[p] = a[i + u] === b[j + v] ?
          1 + lcs[p + stride + 1] : Math.max(lcs[p + stride], lcs[p + 1])
      }
    }
    let x = 0, y = 0
    while (x < n || y < m) {
      if (x < n && y < m && a[i + x] === b[j + y]) { x++; y++; continue }
      const u = x, v = y
      while (x < n || y < m) {
        if (x < n && y < m && a[i + x] === b[j + y]) break
        const p = x * stride + y
        if (x < n && (y === m || lcs[p + stride] >= lcs[p + 1])) x++
        else y++
      }
      result.push({ i: i + u, j: j + v, old: a.slice(i + u, i + x), now: b.slice(j + v, j + y) })
    }
  }
  walk(0, a.length, 0, b.length, 0)
  return result
}

function uniqueAnchors(a, i, endA, b, j, endB) {
  function singles(list, start, end) {
    const out = new Map()
    for (let t = start; t < end; t++) {
      const line = list[t]
      out.set(line, out.has(line) ? -1 : t)
    }
    return out
  }
  const left = singles(a, i, endA), right = singles(b, j, endB)
  const tails = []
  for (const [line, x] of left) {
    const y = right.get(line)
    if (x < 0 || y === undefined || y < 0) continue
    let l = 0, r = tails.length
    while (l < r) {
      const mid = (l + r) >> 1
      if (tails[mid].y < y) l = mid + 1
      else r = mid
    }
    tails[l] = { x, y, prev: tails[l - 1] }
  }
  const pairs = []
  for (let t = tails.at(-1); t; t = t.prev) pairs.push([t.x, t.y])
  return pairs.reverse()
}

export function blocksFromText(before, after) {
  const a = kmLines(asLF(before)), b = kmLines(asLF(after))
  return differences(a, b).map(h => ({
    ...h,
    left: b.slice(Math.max(0, h.j - 3), h.j),
    right: b.slice(h.j + h.now.length, h.j + h.now.length + 3)
  }))
}

function patchLine(prefix, line) {
  return prefix + line + (line.endsWith('\n') ? '' : '\n\\ No newline at end of file\n')
}

// Count the *proposed* net change for a single path. Source code can begin
// with "++" or "--", so skip the header structurally, before the first hunk.
export function patchCounts(patch) {
  let added=0, removed=0
  const header=patch.indexOf('\n@@ ')
  if (header>=0) {
    for (let offset=header+1; offset<patch.length;) {
      if (patch[offset]==='+') added++
      if (patch[offset]==='-') removed++
      const end=patch.indexOf('\n',offset)
      if (end<0) break
      offset=end+1
    }
  }
  return { added, removed }
}

// Output a worktree patch; no index, mode, rename or binary operations.
export function filePatch(path, current, proposed) {
  if (current === proposed) return ''
  const a = kmLines(current ?? ''), b = kmLines(proposed ?? '')
  const deltas = differences(a, b)
  const name = p => p.includes(' ') ? p + '\t' : p
  const oldPath = current === null ? '/dev/null' : name('a/' + path)
  const newPath = proposed === null ? '/dev/null' : name('b/' + path)
  let patch = 'diff --git a/' + path + ' b/' + path + '\n'
  if (current === null) patch += 'new file mode 100644\n'
  if (proposed === null) patch += 'deleted file mode 100644\n'
  if (!deltas.length) return patch
  patch += '--- ' + oldPath + '\n+++ ' + newPath + '\n'
  const context = 3
  for (let k = 0; k < deltas.length;) {
    const first = deltas[k]
    const start = Math.max(0, first.i - context)
    const startB = first.j - (first.i - start)
    let end = start, delta = 0, text = ''
    do {
      const h = deltas[k++]
      while (end < h.i) text += patchLine(' ', a[end++])
      for (const line of h.old) text += patchLine('-', line)
      for (const line of h.now) text += patchLine('+', line)
      delta += h.now.length - h.old.length
      end += h.old.length
    } while (k < deltas.length && deltas[k].i - end <= 2 * context)
    const limit = Math.min(a.length, end + context)
    while (end < limit) text += patchLine(' ', a[end++])
    const count = end - start, countB = count + delta
    patch += '@@ -' + (start + (count ? 1 : 0)) + ',' + count +
      ' +' + (startB + (countB ? 1 : 0)) + ',' + countB + ' @@\n' + text
  }
  return patch
}
