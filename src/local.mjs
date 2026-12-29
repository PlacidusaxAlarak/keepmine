// Node-only I/O. No Git operations, shell evaluation or writes. Keep local
// discovery opt-in, bounded, and limited to sessions for this exact project.
import { constants, openSync, closeSync, readSync, fstatSync, lstatSync, realpathSync, readdirSync } from 'node:fs'
import { resolve, join, sep, parse, relative, isAbsolute, dirname } from 'node:path'
import { homedir } from 'node:os'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { decodeText, limits, rootName, safePath } from './common.mjs'
import { makeSessionReader, parseSession } from './parse.mjs'
import { filePatch } from './diff.mjs'
import { textDigest } from './archive.mjs'
import { uniquePaths } from './common.mjs'

export function sameProject(a, b) {
  if (!a || !b) return false
  const normalize = s => process.platform === 'win32' ? rootName(s).toLowerCase() : rootName(s)
  return normalize(a) === normalize(b)
}
function isBelow(root, child) {
  const sub = relative(root, child)
  return sub && sub !== '..' && !sub.startsWith('..' + sep) && !isAbsolute(sub)
}

function boundedRead(file, stat, limit, headOnly = false, root) {
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0))
  try {
    const current = fstatSync(fd)
    if (current.dev !== stat.dev || current.ino !== stat.ino || !current.isFile() || current.nlink > 1 ||
        (!headOnly && current.size > limit)) throw new Error('Non-regular, linked, changed or oversized file')
    if (root && (!isBelow(root, realpathSync(file)) || !sameProject(realpathSync(file),file))) throw new Error('Outside root')
    const buffer = Buffer.alloc(Math.min(current.size, limit))
    let offset = 0
    while (offset < buffer.length) {
      const n = readSync(fd, buffer, offset, buffer.length - offset, offset)
      if (!n) throw new Error('File changed during read')
      offset += n
    }
    const end = fstatSync(fd)
    if (!headOnly && (end.size !== current.size || end.mtimeMs !== current.mtimeMs))
      throw new Error('File changed during read')
    return buffer
  } finally { closeSync(fd) }
}
export function readLog(file) {
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.size > limits.log || stat.nlink > 1)
    throw new Error('Use a regular, unlinked UTF-8 session or patch up to 64 MiB.')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(boundedRead(file,stat,limits.log))
}

// Stream JSONL from a stable descriptor. Large sessions often contain
// megabytes of unrelated tool output that we can discard immediately.
export function readSessionFile(file, options = {}) {
  if (!/\.jsonl$/i.test(file)) return parseSession(readLog(file),options)
  const original = lstatSync(file)
  if (!original.isFile() || original.nlink > 1 || original.size > limits.jsonl)
    throw new Error('Use a regular, unlinked JSONL file up to 512 MiB.')
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0))
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.nlink > 1 || stat.dev !== original.dev || stat.ino !== original.ino ||
        stat.size !== original.size) throw new Error('Session changed during open.')
    const reader = makeSessionReader(options)
    const buffer = Buffer.alloc(limits.chunk)
    const decoder = new TextDecoder('utf-8', { fatal:true })
    let offset = 0
    while (offset < stat.size) {
      const n = readSync(fd,buffer,0,Math.min(buffer.length,stat.size-offset),offset)
      if (!n) throw new Error('Session changed during read.')
      reader.push(decoder.decode(buffer.subarray(0,n),{stream:true}))
      offset += n
    }
    reader.push(decoder.decode())
    const end = fstatSync(fd)
    if (end.size !== stat.size || end.mtimeMs !== stat.mtimeMs)
      throw new Error('Session changed during read. Retry after the writer stops.')
    return reader.finish()
  } finally { closeSync(fd) }
}

export function projectFile(root, name) {
  if (!safePath(name)) throw new Error('Unsafe path')
  const parts = name.split('/')
  let full = root
  for (let i = 0; i < parts.length; i++) {
    full = join(full, parts[i])
    if (!isBelow(root, full)) throw new Error('Path outside project')
    let stat
    try { stat = lstatSync(full) } catch (e) {
      if (e.code === 'ENOENT') return null
      throw e
    }
    if (stat.isSymbolicLink()) throw new Error('Symbolic links skipped')
    if (i < parts.length - 1) {
      if (!stat.isDirectory()) throw new Error('Non-directory component')
    } else {
      if (!stat.isFile() || stat.size > limits.text || stat.nlink > 1) throw new Error('Unreadable file')
      return decodeText(boundedRead(full,stat,limits.text,false,root))
    }
  }
}
export function loadWorkspace(root, session) {
  if (!lstatSync(root).isDirectory() || !sameProject(realpathSync(root),root)) throw new Error('Choose a real project folder.')
  const names = new Set(session.turns.flatMap(t => t.edits.map(e => e.path)))
  const files = new Map()
  const unreadable = []
  let bytes = 0
  for (const name of names) {
    try {
      const text = projectFile(root, name)
      const size = text ? Buffer.byteLength(text) : 0
      if (bytes + size > limits.totalText) throw new Error('Workspace limit')
      files.set(name, text)
      bytes += size
    } catch {
      unreadable.push(name)
    }
  }
  session.unreadable = unreadable
  if (unreadable.length) session.warnings.fileRead = unreadable.length
  else delete session.warnings.fileRead
  return files
}

function entries(parent) {
  try {
    if (!lstatSync(parent).isDirectory() || !sameProject(realpathSync(parent), parent)) return []
    return readdirSync(parent, { withFileTypes: true })
  } catch { return [] }
}
function subdirs(root, regex) {
  return entries(root).filter(d => d.isDirectory() && regex.test(d.name)).map(d => d.name).sort().reverse()
}
function candidatePaths(root, base, claude) {
  const candidates = []
  function include(folder, pattern, codex) {
    for (const f of entries(folder)) {
      if (!f.isFile() || !pattern.test(f.name)) continue
      try {
        const path = join(folder, f.name)
        const stat = lstatSync(path)
        if (stat.isFile() && stat.nlink === 1)
          candidates.push({ path, stamp: stat.mtimeMs, stat, codex })
      } catch { /* A session may disappear while listing. */ }
    }
  }
  const projects = join(claude,'projects')
  const tag = root.replace(/[^a-zA-Z0-9]/g, '-')
  const projectDirs = subdirs(projects,/./).filter(d => d === tag || d === tag.replace(/-+/g, '-'))
  for (const name of projectDirs) include(join(projects,name),/\.jsonl$/,false)
  let days = 0, count = candidates.length
  recent: for (const y of subdirs(base,/^\d{4}$/)) {
    for (const m of subdirs(join(base,y),/^\d\d$/)) {
      for (const d of subdirs(join(base,y,m),/^\d\d$/)) {
        include(join(base,y,m,d),/^rollout-.*\.jsonl$/,true)
        if (++days >= 45 || candidates.length-count >= 500) break recent
      }
    }
  }
  return candidates.sort((a,b) => b.stamp-a.stamp).slice(0,500)
}
export function discover(root) {
  if (sameProject(root,homedir()) || parse(root).root === root)
    throw new Error('Run --latest in the specific project folder, not your home or drive root.')
  const codex = resolve(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions')
  const claude = resolve(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'))
  const candidates = candidatePaths(root, codex, claude)
  let skipped = 0, scanned = 0
  for (const item of candidates) {
    try {
      if (item.codex) {
        // The session_meta object can contain a very long instructions field.
        // Test for the serialized directory first, then verify parsed metadata.
        const prefix = boundedRead(item.path,item.stat,16384,true).toString('utf8')
        if (!prefix.includes(JSON.stringify(root).slice(1,-1)) &&
            !prefix.includes(JSON.stringify(rootName(root)).slice(1,-1))) continue
      }
      if (item.stat.size > limits.jsonl) { skipped++; continue }
      if ((scanned += item.stat.size) > limits.jsonl) break
      const s = readSessionFile(item.path)
      if (sameProject(s.root,root) && s.turns.length) return { session: s, skipped }
    } catch { skipped++ }
  }
  throw new Error('No supported recent edits found for this exact folder. ' +
    (skipped ? skipped + ' unreadable or unsupported logs skipped. ' : '') +
    'Try --session PATH or --demo.')
}

// The self-contained page receives only parsed edits and matched project files.
// Escaping '<' also protects HTML's raw-text parser from a closing script tag.
export function embed(html, session, files, turn) {
  if (!session) return html
  const data = JSON.stringify({
    session: { ...session, root: '', label: '' }, files: [...files], turn
  }).replace(/[<>&\u2028\u2029]/g,c => '\\u' + c.charCodeAt(0).toString(16).padStart(4,'0'))
  const marker = '<script id="local-data" type="application/json">null</script>'
  if (!html.includes(marker)) throw new Error('Rebuild docs/index.html first.')
  return html.replace(marker, () => marker.replace('null', () => data))
}

export async function serveOnce(html, lifetime = 180_000) {
  const route = '/' + randomBytes(24).toString('hex')
  let host, served = false, timer
  const server = createServer((request,response) => {
    response.setHeader('Cache-Control','no-store, private')
    response.setHeader('Referrer-Policy','no-referrer')
    response.setHeader('X-Content-Type-Options','nosniff')
    response.setHeader('X-Frame-Options','DENY')
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    if (served || request.method !== 'GET' || request.url !== route || request.headers.host !== host ||
        request.headers.origin && request.headers.origin !== 'http://' + host ||
        request.headers['sec-fetch-site'] === 'cross-site') {
      response.writeHead(404).end()
      return
    }
    served = true
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' })
    response.end(html)
    server.close()
  })
  server.requestTimeout = 8_000
  server.headersTimeout = 5_000
  server.on('close',() => clearTimeout(timer))
  await new Promise((ok,fail) => { server.once('error',fail); server.listen(0,'127.0.0.1',ok) })
  host = '127.0.0.1:' + server.address().port
  timer = setTimeout(() => { server.close();server.closeAllConnections() }, lifetime)
  return { server, url: 'http://' + host + route }
}

// Detect accidental changes between preview and use. The manifest is not
// signed: only verify bundles you produced and have inspected yourself.
export async function verifyReview(root, manifestPath) {
  const source = realpathSync(dirname(manifestPath))
  const meta = JSON.parse(readLog(manifestPath))
  if (meta?.format !== 'keepmine/1' || !Array.isArray(meta.files) || !meta.files.length ||
      meta.files.length > limits.files || typeof meta.patchSha256 !== 'string')
    throw new Error('Expected a review.json from an extracted KeepMine ZIP.')
  const paths = meta.files.map(f => f?.path)
  if (!paths.every(safePath) || uniquePaths(paths).size || new Set(paths).size !== paths.length)
    throw new Error('Invalid or ambiguous path in review.')
  const patch = readLog(join(source,'undo.patch'))
  if (await textDigest(patch) !== meta.patchSha256) throw new Error('The exported patch changed since preview.')
  const diffs = []
  let size = 0
  for (const { path, currentSha256, proposedSha256, action } of meta.files) {
    if (action === 'unchanged') continue
    const original = projectFile(root, path)
    if (await textDigest(original) !== currentSha256) throw new Error('Current file changed since preview: ' + path)
    const proposal = action === 'remove' ? null : projectFile(source, 'files/'+path)
    if (!['remove','edit','restore'].includes(action) || original === proposal ||
        (original === null) !== (action === 'restore') || (proposal === null) !== (action === 'remove'))
      throw new Error('Inconsistent review entry: ' + path)
    if (await textDigest(proposal) !== proposedSha256) throw new Error('Proposed file changed since preview: ' + path)
    size += Buffer.byteLength(original ?? '') + Buffer.byteLength(proposal ?? '')
    if (size > limits.totalText * 2) throw new Error('Review exceeds the verification limit.')
    diffs.push(filePatch(path, original, proposal))
  }
  if (!diffs.length || diffs.join('') !== patch) throw new Error('Files and patch disagree. Generate a fresh review.')
  return diffs.length
}
