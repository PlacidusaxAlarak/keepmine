// Inputs are untrusted data, including filenames and the tool's own transcript.
export const limits = Object.freeze({
  text: 2 * 1024 * 1024, lines: 60_000, log: 64 * 1024 * 1024,
  jsonl: 512 * 1024 * 1024, chunk: 256 * 1024,
  events: 100_000, operations: 2_000, files: 500, editsPerFile: 100,
  totalText: 32 * 1024 * 1024, row: 4 * 1024 * 1024
})

export function slash(s) {
  return typeof s === 'string' ? s.replaceAll('\\', '/') : ''
}

export function rootName(raw) {
  const name = slash(raw)
  return name === '/' ? '/' : name.replace(/\/+$/, '')
}

export function safePath(raw) {
  if (!raw || typeof raw !== 'string' || raw.length > 1024 ||
      /[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff<>:"|?*\\]/.test(raw) ||
      !raw.isWellFormed?.() && /[\ud800-\udfff]/u.test(raw)) return false
  const parts = raw.split('/')
  if (parts.length > 60) return false
  for (const name of parts) {
    if (!name || name === '.' || name === '..' || name.length > 255 || /[ .]$|^ /.test(name)) return false
    if (/^(?:\.git|\.hg|\.svn|\.idea|\.ssh|\.gnupg|\.aws|\.kube|\.docker|\.config|\.npmrc|\.netrc|\.pypirc|\.codex|\.claude|node_modules|\.env(?:\..*)?|id_[\w-]+|credentials(?:\..*)?|secrets?(?:\..*)?|con|prn|aux|nul|(?:lpt|com)[0-9])$/i.test(name) ||
        /\.(?:key|pem|pfx|p12|jks|keystore|kdbx|der)$/i.test(name) ||
        /^(?:con|prn|aux|nul|(?:lpt|com)[0-9])\./i.test(name)) return false
  }
  return true
}

export function relativePath(raw, root) {
  let path = slash(raw)
  const base = rootName(root)
  if (path.startsWith('./')) path = path.slice(2)
  if (path.startsWith('/') || /^[a-z]:/i.test(path)) {
    if (!base || base === '/' || !/^(?:[a-z]:\/|\/[^/])/i.test(base)) return null
    const prefix = base + '/'
    const win = /^[a-z]:/i.test(base)
    if (!(win ? path.toLowerCase().startsWith(prefix.toLowerCase()) : path.startsWith(prefix))) return null
    path = path.slice(prefix.length)
  }
  return safePath(path) ? path : null
}

export function checkedText(value) {
  return typeof value === 'string' && value.length <= limits.text &&
    !value.includes('\0') && !/[\ud800-\udfff]/u.test(value) &&
    new TextEncoder().encode(value).length <= limits.text &&
    (value.match(/\n/g)?.length || 0) < limits.lines
}

export function decodeText(buffer) {
  // A BOM is part of the file. Decoder defaults would silently drop it.
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer)
  if (!checkedText(text)) throw new Error('textLimit')
  return text
}

export function uniquePaths(paths) {
  const names = new Map()
  const ambiguous = new Set()
  for (const p of paths) {
    const key = p.normalize('NFC').toLowerCase()
    if (names.has(key) && names.get(key) !== p) {
      ambiguous.add(p)
      ambiguous.add(names.get(key))
    }
    names.set(key, p)
  }
  // A path cannot be a file and also a directory containing another
  // exported file. Check either arrival order and case-insensitive systems.
  for (const [key,path] of names) {
    for (let i=key.indexOf('/'); i>=0; i=key.indexOf('/',i+1)) {
      const parent = names.get(key.slice(0,i))
      if (parent) { ambiguous.add(path); ambiguous.add(parent) }
    }
  }
  return ambiguous
}

export function plainLabel(value, max = 100) {
  return typeof value === 'string' ?
    value.replace(/[\x00-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, max) : ''
}

// Keep the actual bytes for patch downloads. Make directional overrides
// and non-printing controls visible in previews and terminal output.
export function displayText(value) {
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]|\r(?!\n)/g,
    s => '⟦U+' + s.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + '⟧')
}
