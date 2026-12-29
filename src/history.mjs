// Search only the metadata already selected for a local review. Never index
// file contents, full messages or commands. Search keys are for display only.
function searchKey(s) {
  return s.normalize('NFKC').toLowerCase().replaceAll('\\','/')
}

export function localTime(value) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(value || '')) return ''
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  const two = n => String(n).padStart(2,'0')
  return [date.getFullYear(),two(date.getMonth()+1),two(date.getDate())].join('-') +
    ' ' + two(date.getHours()) + ':' + two(date.getMinutes())
}

export function indexTurns(sessions) {
  return sessions.flatMap((s,group) => s.turns.map((turn,index) => {
    const paths = [...new Set(turn.edits.map(e=>e.path))]
    const time = localTime(turn.stamp)
    const key = searchKey([s.source, time, turn.title, 'turn '+turn.number, '第'+turn.number+'轮',...paths].join('\n'))
    return { group, index, paths, key, time, stamp:time ? Date.parse(turn.stamp) : 0 }
  })).sort((a,b) => b.stamp-a.stamp || a.group-b.group || b.index-a.index)
}

export function findTurns(rows, raw, limit=60) {
  const words = searchKey(raw.slice(0,200)).trim().split(/\s+/).filter(Boolean)
  let count = 0
  const results = []
  for (const row of rows) {
    if (!words.every(word => row.key.includes(word))) continue
    if (++count > limit) continue
    // A matching file should open directly, even in a turn touching dozens
    // of files. A query that matches only the title opens the first file.
    let best = 0, file = 0
    if (words.length) for (const [i,path] of row.paths.entries()) {
      const key = searchKey(path)
      const score = words.reduce((n,w) => n + (key.includes(w) ? w.length : 0),0)
      if (score > best) { file = i; best = score }
    }
    results.push({ ...row, file })
  }
  return { results, count }
}
