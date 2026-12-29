import { safePath, uniquePaths } from './common.mjs'

// Small, uncompressed ZIPs. No filesystem operations or external libraries.
// Paths are always UTF-8 project-relative names under files/ plus two receipts.
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n >>> 0
})
function crc32(bytes) {
  let state = 0xffffffff
  for (const byte of bytes) state = (state >>> 8) ^ CRC_TABLE[(state ^ byte) & 255]
  return (state ^ 0xffffffff) >>> 0
}
export function zipEntries(entries) {
  if (!entries.length || entries.length > 510) throw new Error('logLimit')
  const paths = entries.map(([name]) => name)
  if (uniquePaths(paths).size || new Set(paths).size !== paths.length) throw new Error('collision')
  const enc = new TextEncoder()
  const local = [], central = []
  let offset = 0, catalogSize = 0
  for (const [path, content] of entries) {
    if (!safePath(path) || typeof content !== 'string') throw new Error('unsafe')
    const data = enc.encode(content), name = enc.encode(path), crc = crc32(data)
    function record(catalog) {
      const b = new Uint8Array((catalog ? 46 : 30) + name.length)
      const v = new DataView(b.buffer)
      const u32 = (k, n) => v.setUint32(k, n, true), u16 = (k, n) => v.setUint16(k, n, true)
      u32(0, catalog ? 0x02014b50 : 0x04034b50)
      const x = catalog ? 2 : 0
      if (catalog) { u16(4, 20); u32(42, offset) }
      u16(4+x,20); u16(6+x,0x800); u16(12+x,33) // 1980-01-01
      u32(14+x,crc); u32(18+x,data.length); u32(22+x,data.length); u16(26+x,name.length)
      b.set(name,b.length-name.length)
      return b
    }
    const header = record(false), entry = record(true)
    local.push(header,data); central.push(entry)
    offset += header.length + data.length; catalogSize += entry.length
    if (offset > 100 * 1024 * 1024) throw new Error('logLimit')
  }
  const end = new Uint8Array(22), view = new DataView(end.buffer)
  view.setUint32(0,0x06054b50,true)
  view.setUint16(8,entries.length,true); view.setUint16(10,entries.length,true)
  view.setUint32(12,catalogSize,true); view.setUint32(16,offset,true)
  return new Blob([...local,...central,end], { type: 'application/zip' })
}

export function receipt(session, turn, plan) {
  return {
    format: 'keepmine/1', source: session.source, turn: turn.number, warnings: session.warnings,
    ...(session.onePath ? {scope:'one-path'} : {}),
    files: plan.files.map(f => ({
      path: f.path,
      ...(f.laterTurns ? {laterTurns:f.laterTurns} : {}),
      ...(f.edits[0]?.indexStatus ? {gitObjects:f.edits[0].indexStatus} : {}),
      action: !f.patch ? 'unchanged' : f.current === null ? 'restore' : f.proposed === null ? 'remove' : 'edit',
      blocks: f.actions.map(a => ({
        record: a.line, state: a.reason || (a.selected ? 'selected' : 'skipped'),
        ...(a.protectedBy ? {protectedBy:a.protectedBy} : {}),
        ...(a.nearby ? {nearby:true} : {})
      }))
    }))
  }
}

export async function textDigest(text) {
  if (text === null) return null
  const bytes = new TextEncoder().encode(text)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')
}

export async function reviewManifest(session, turn, plan) {
  const data = receipt(session, turn, plan)
  data.patchSha256 = await textDigest(plan.patch)
  for (const [i,file] of plan.files.entries()) {
    if (!file.patch) continue
    data.files[i].currentSha256 = await textDigest(file.current)
    data.files[i].proposedSha256 = await textDigest(file.proposed)
  }
  return data
}

export async function reviewZip(session, turn, plan) {
  const data = await reviewManifest(session, turn, plan)
  return zipEntries([
    ['undo.patch', plan.patch],
    ['review.json', JSON.stringify(data, null, 2) + '\n'],
    ...plan.files.filter(f => f.patch && f.proposed !== null).map(f => ['files/' + f.path, f.proposed])
  ])
}
