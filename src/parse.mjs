import { limits, rootName, relativePath, slash, plainLabel, checkedText, uniquePaths } from './common.mjs'
import { parseHunks, parseGitPatch } from './unified.mjs'

const isText = x => typeof x === 'string'
function labelOf(content) {
  if (Array.isArray(content)) return plainLabel(content.find(c => c && isText(c.text))?.text)
  return plainLabel(content)
}

// JSONL is fed incrementally. A single large command result is skipped as
// one physical record, even if it spans many reads. Lines keep their original
// numbers. In particular, never split a truncated record into new evidence.
export function makeSessionReader({ root = '', label = '' } = {}) {
  const result = { source: '', root: '', label: plainLabel(label), turns: [], warnings: {} }
  const warn = reason => { result.warnings[reason] = (result.warnings[reason] || 0) + 1 }
  const seen = new Set(), turns = new Map()
  let active = null, count = 0, total = 0, ordinal = 0
  function use(source) {
    if (result.source && result.source !== source) throw new Error('mixedLog')
    result.source = source
  }
  function captureRoot(s) {
    if (isText(s) && s && !result.root) result.root = rootName(s)
  }
  function turn(id, stamp = '', title = '') {
    const key = id || 'row-' + (ordinal + 1)
    if (!turns.has(key)) {
      const entry = { number: ++ordinal, stamp: plainLabel(stamp, 40), title: plainLabel(title), edits: [] }
      turns.set(key, entry)
      result.turns.push(entry)
    }
    const found = turns.get(key)
    if (title && !found.title) found.title = plainLabel(title)
    return found
  }
  function add(target, raw, data, line, cwd = '') {
    const path = relativePath(raw, result.root || cwd || root)
    if (!path) return warn('unsafe')
    if (cwd && result.root && rootName(cwd) !== result.root && !/^(\/|[a-z]:[\\/])/i.test(raw))
      return warn('unsafe')
    for (const field of ['before', 'after']) {
      if (data[field] !== undefined && data[field] !== null && !checkedText(data[field])) return warn('large')
    }
    if (!data.blocks && !data.unverifiedAdd && (data.before === undefined || data.after === undefined ||
        data.before === data.after)) return warn('unavailable')
    const size = JSON.stringify(data).length
    if (++count > limits.operations || (total += size) > limits.totalText) throw new Error('logLimit')
    target.edits.push({ ...data, path, line, id: count })
  }
  function once(provider, id) {
    if (typeof id !== 'string' || !id) return true
    const key = provider + ':' + id
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }
  function change(target, name, item, line, cwd) {
    if (item?.move_path || item?.movePath) return warn('moved')
    // Codex can emit the same "add" for a genuinely new path and an
    // overwrite. An after-image alone can be saved but cannot justify deletion.
    if (item?.type === 'add' && isText(item.content))
      add(target, name, { unverifiedAdd: true, after: item.content }, line, cwd)
    else if (item?.type === 'delete' && isText(item.content)) add(target, name, { before: item.content, after: null }, line, cwd)
    else if (item?.type === 'update' && isText(item.unified_diff)) {
      let blocks
      try { blocks = parseHunks(item.unified_diff).blocks } catch { return warn('unsupported') }
      add(target, name, { blocks }, line, cwd)
    } else warn('unsupported')
  }
  function patch(text) {
    use('Git patch')
    const t = turn('patch')
    for (const { path, ...data } of parseGitPatch(text)) add(t, path, data, 1)
  }
  const pending = new Map(), commands = new Set()
  let cwd = ''
  const codex = (row, line) => {
    use('Codex')
    const p = row.payload
    if (!p) return
    if (row.type === 'session_meta' || row.type === 'turn_context') {
      captureRoot(p.cwd)
      if (isText(p.cwd)) cwd = p.cwd
      if (row.type === 'turn_context' && p.turn_id) active = turn(p.turn_id, row.timestamp)
      return
    }
    if (row.type === 'response_item') {
      if (p.type === 'function_call' && ['exec_command', 'shell', 'shell_command'].includes(p.name))
        commands.add(p.call_id || 'shell-' + line)
      if ((p.type === 'custom_tool_call' || p.type === 'function_call') && p.name === 'apply_patch')
        pending.set(p.call_id || 'patch-' + line, true)
      return
    }
    if (row.type !== 'event_msg') return
    const item = p.type === 'item_completed' ? p.item : null
    const id = p.turn_id || p.turn_attribution?.turn_id
    if (p.type === 'task_started' || p.type === 'turn_started') {
      active = turn(id, row.timestamp)
      return
    }
    if (p.type === 'user_message' || item?.type === 'UserMessage') {
      const title = labelOf(item?.content || p.message)
      if (id) active = turn(id, row.timestamp, title)
      else if (!active || active.edits.length) active = turn(null, row.timestamp, title)
      else if (title) active.title = title
      return
    }
    if (p.type !== 'patch_apply_end' && item?.type !== 'FileChange') return
    const record = item || p
    const call = record.id || record.call_id
    commands.delete(call)
    pending.delete(call)
    if (!once('codex', call)) return
    if (record.success === false || (record.status ? record.status !== 'completed' : record.success !== true))
      return warn('failed')
    const target = id ? turn(id, row.timestamp) : (active ??= turn(null, row.timestamp))
    const changes = Object.entries(record.changes || {})
    if (!changes.length) warn('unavailable')
    for (const [name, v] of changes) change(target, name, v, line, cwd)
  }
  const claude = (row, line) => {
    use('Claude Code')
    captureRoot(row.cwd)
    const content = row.message?.content
    if (row.type === 'user' && (isText(content) || Array.isArray(content) && content.some(x => x?.type === 'text') &&
        !content.some(x => x?.type === 'tool_result'))) {
      active = turn(row.promptId || row.uuid, row.timestamp, labelOf(content))
    }
    if (!Array.isArray(content)) return
    for (const part of content) {
      if (row.type === 'assistant' && part?.type === 'tool_use') {
        if (part.name === 'Bash' || part.name === 'PowerShell') commands.add(part.id || line)
        if (part.id && ['Edit', 'Write', 'MultiEdit'].includes(part.name))
          pending.set(part.id, { target: (active ??= turn(row.promptId, row.timestamp)), tool: part.name })
        continue
      }
      if (row.type !== 'user' || part?.type !== 'tool_result') continue
      const call = part.tool_use_id, req = pending.get(call)
      pending.delete(call)
      if (!once('claude', call)) continue
      const r = row.toolUseResult
      if (!req && !r?.filePath) continue
      if (part.is_error || r?.staged || row.permissionDecision?.decision === 'deny') { warn('failed'); continue }
      if (!r || !r.filePath || content.filter(c => c?.type === 'tool_result').length !== 1) {
        warn('unavailable'); continue
      }
      if (!req && !('originalFile' in r && (r.type === 'update' || r.type === 'create' || isText(r.oldString))))
        continue
      const target = req?.target || (active ??= turn(row.promptId, row.timestamp))
      if (r.type === 'create' && r.originalFile === null && isText(r.content)) {
        // A Write to a pre-existing empty file can produce this exact receipt.
        add(target, r.filePath, { unverifiedAdd: true, after: r.content }, line, row.cwd)
      } else if (r.type === 'update' && isText(r.originalFile) && isText(r.content)) {
        add(target, r.filePath, { before: r.originalFile, after: r.content }, line, row.cwd)
      } else if (isText(r.oldString) && isText(r.newString) && r.oldString && isText(r.originalFile) &&
          r.originalFile.includes(r.oldString)) {
        const before = r.originalFile
        const parts = before.split(r.oldString)
        if (!r.replaceAll && parts.length !== 2) { warn('unavailable'); continue }
        if (parts.length * r.newString.length > 2 * limits.text) { warn('large'); continue }
        add(target, r.filePath, { before, after: parts.join(r.newString) }, line, row.cwd)
      } else if (Array.isArray(r.structuredPatch) && r.structuredPatch.length) {
        let blocks
        try {
          blocks = parseHunks(r.structuredPatch.map(h =>
            '@@ -' + h.oldStart + ',' + h.oldLines + ' +' + h.newStart + ',' + h.newLines + ' @@\n' + h.lines.join('\n')
          ).join('\n')).blocks
        } catch { warn('unsupported'); continue }
        add(target, r.filePath, { blocks }, line, row.cwd)
      } else warn('unavailable')
    }
  }
  const gemini = (row, line) => {
    use('Gemini CLI')
    if (row.type === 'user') {
      const parts = Array.isArray(row.content) ? row.content : []
      // Gemini CLI records tool replies as user messages. Neither those
      // replies nor the injected session context start a new human turn.
      if (parts.some(p => p?.functionResponse) || row.content?.functionResponse) return
      const message = isText(row.content) ? row.content : parts.find(p => isText(p?.text))?.text
      if (message?.startsWith('<session_context>')) {
        const dirs = /- \*\*Workspace Directories:\*\*\r?\n((?:  - [^\r\n]+\r?\n)+)/.exec(message)
        const roots = dirs?.[1].trimEnd().split(/\r?\n/).map(x => x.slice(4)) || []
        if (!result.root && roots.length === 1 && roots[0].length <= 1024) captureRoot(roots[0])
        return
      }
      if (message?.trim()) active = turn(row.id, row.timestamp, labelOf(row.content))
    }
    if (row.$rewindTo || row.$patch?.removeIds || row.$set?.messages) warn('history')
    if (row.type !== 'gemini' || !Array.isArray(row.toolCalls)) return
    for (const call of row.toolCalls) {
      if (!call) continue
      if (call.name === 'run_shell_command') commands.add(call.id || line)
      if (!['replace', 'write_file', 'edit'].includes(call.name)) continue
      if (call.status !== 'success') { warn('failed'); continue }
      if (!once('gemini', call.id)) continue
      const r = call.resultDisplay
      if (!r?.filePath || !isText(r.newContent) || !(isText(r.originalContent) || r.isNewFile === true)) {
        warn('unavailable'); continue
      }
      if (r.isNewFile === true && r.originalContent) { warn('unavailable'); continue }
      const before = r.isNewFile === true ? null : r.originalContent
      add(active ??= turn(null, row.timestamp), r.filePath, { before, after: r.newContent }, line)
    }
  }
  let runID = '', runEnded = false
  const openCodeRun = (row,line) => {
    if (!runID && result.source === 'OpenCode') throw new Error('mixedLog')
    use('OpenCode')
    const part = row.part
    if (runID && row.sessionID !== runID || part?.sessionID && part.sessionID !== row.sessionID)
      throw new Error('mixedLog')
    if (runEnded && ['step_start','tool_use'].includes(row.type)) throw new Error('mixedLog')
    runID = row.sessionID
    if (row.type === 'step_finish' && part?.reason === 'stop') runEnded = true
    if (row.type !== 'tool_use' || part?.type !== 'tool') return
    const date = new Date(row.timestamp)
    const stamp = Number.isFinite(date.getTime()) ? date.toISOString() : ''
    const meta = part.state?.metadata?.metadata || part.state?.metadata
    // Run JSONL lacks the export's root field. When the completed tool
    // provides both an absolute input and a relative changed path, require
    // them to agree. Do not infer file changes from the input itself.
    if (part.state?.status === 'completed' && Array.isArray(meta?.files) && meta.files.length === 1) {
      const absolute = slash(part.state.input?.path || part.state.input?.filePath)
      const local = relativePath(meta.files[0]?.file,'')
      if (local && /^(?:\/|[a-z]:\/)/i.test(absolute)) {
        if (!absolute.endsWith('/'+local)) return warn('unsafe')
        const base = rootName(absolute.slice(0,-local.length))
        if (result.root && result.root !== base) throw new Error('mixedLog')
        captureRoot(base)
      }
    }
    openCodeTool(part,line,() => active ??= turn('opencode-run',stamp),{add,warn,once,commands})
  }
  let records = 0
  function record(row, line) {
    if (++records > limits.events) throw new Error('logLimit')
    if (!row || typeof row !== 'object') { warn('broken'); return }
    if (['session_meta', 'turn_context', 'event_msg', 'response_item'].includes(row.type)) codex(row, line)
    else if (row.message && ['user', 'assistant'].includes(row.type)) claude(row, line)
    else if (isText(row.sessionID) && row.sessionID && row.part &&
        ['step_start','step_finish','tool_use'].includes(row.type)) openCodeRun(row,line)
    else if (Array.isArray(row.messages) && (row.info?.location || row.messages.some(m => m?.info && Array.isArray(m.parts)))) {
      if (runID || result.source === 'OpenCode') throw new Error('mixedLog')
      use('OpenCode')
      captureRoot(row.info?.location?.directory || row.info?.directory || row.session?.directory)
      parseOpenCode(row.messages, { turn, add, warn, once, commands })
    } else if (Array.isArray(row.messages) && row.messages.some(m => m?.type === 'gemini')) {
      for (const [index, msg] of row.messages.entries()) if (msg) gemini(msg, index + 1)
    } else if (row.type === 'gemini' || row.projectHash || row.$patch || row.$rewindTo ||
        row.type === 'user' && row.content && !row.message) gemini(row, line)
  }

  let lineNo = 0, tail = '', oversized = false
  function acceptLine() {
    if (++lineNo > limits.events) throw new Error('logLimit')
    const raw = tail.trim()
    tail = ''
    if (oversized) { oversized = false; active = null; return }
    if (!raw) return
    let row
    try { row = JSON.parse(raw) } catch { warn('broken'); active = null; return }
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
    if (commands.size) result.warnings.shell = commands.size
    if (pending.size) result.warnings.unconfirmed = pending.size
    if (!result.source) throw new Error('unknownFormat')
    const paths = result.turns.flatMap(t => t.edits.map(e => e.path))
    if (new Set(paths).size > limits.files) throw new Error('logLimit')
    if (uniquePaths(paths).size) throw new Error('collision')
    result.turns = result.turns.filter(t => t.edits.length)
    return result
  }
  return { push, record, patch, finish }
}

export function parseSession(input, options) {
  const text = input.replace(/^\ufeff/, '')
  const parser = makeSessionReader(options)
  if (/^(?:diff --git |--- )/.test(text)) {
    parser.patch(text)
    return parser.finish()
  }
  const first = text.trimStart()[0]
  if (first !== '{' && first !== '[') throw new Error('unknownFormat')
  if (text.length > limits.log) throw new Error('logLimit')
  if (first === '[' || !text.includes('\n') || /^\s*\{\s*\n/.test(text) ||
      /"messages"\s*:\s*\[/.test(text.slice(0, 1024))) {
    let data
    try { data = JSON.parse(text) } catch { /* try JSONL */ }
    if (data) {
      if (Array.isArray(data)) data.forEach((row,i) => parser.record(row,i+1))
      else parser.record(data,1)
      return parser.finish()
    }
  }
  parser.push(text)
  return parser.finish()
}

// OpenCode v2 exports flat messages; v1 used {info, parts}. Only accept a
// completed tool's own files, never a whole-session or whole-worktree diff.
function parseOpenCode(messages, { turn, add, warn, once, commands }) {
  let active = null
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]
    if (!m) continue
    const info = m.info || m
    const role = info.role || info.type
    const parts = m.parts || m.content
    const date = new Date(info.time?.created)
    const stamp = isNaN(date.getTime()) ? '' : date.toISOString()
    if (role === 'location-switched') throw new Error('mixedLog')
    if (role === 'shell') commands.add(info.id || i)
    if (role === 'user') active = turn(info.id, stamp, labelOf(m.text || parts))
    if (role !== 'assistant' || !Array.isArray(parts)) continue
    for (const tool of parts) {
      openCodeTool(tool,i+1,() => active ??= turn(info.parentID,stamp),{add,warn,once,commands})
    }
  }
}

function openCodeTool(tool,line,getTurn,{add,warn,once,commands}) {
  if (tool?.type !== 'tool') return
  const name = tool.name || tool.tool, state = tool.state
  if (['bash', 'shell', 'powershell'].includes(name)) commands.add(tool.callID || tool.id || line)
  if (!['edit', 'write', 'multiedit', 'apply_patch'].includes(name)) return
  // executed indicates provider-side execution in OpenCode v2. Local
  // successful edits carry executed: false and state.status: completed.
  if (state?.status !== 'completed') return warn('failed')
  if (!once('opencode', tool.callID || tool.id)) return
  const target = getTurn()
  const meta = state.metadata?.metadata || state.metadata
  const files = meta?.files || (meta?.filediff ? [meta.filediff] : [])
  if (meta?.truncated || !Array.isArray(files) || !files.length) return warn('unavailable')
  for (const file of files) {
    if (!file?.file || file.movePath || file.more) { warn('unsupported'); continue }
    if (isText(file.before) && isText(file.after)) {
      if (file.status === 'added' && file.before || file.status === 'deleted' && file.after) {
        warn('unavailable')
        continue
      }
      add(target, file.file, { before: file.status === 'added' ? null : file.before,
        after: file.status === 'deleted' ? null : file.after }, line)
      continue
    }
    const patch = file.patch
    if (!isText(patch) || !/^@@ -/m.test(patch)) { warn('unavailable'); continue }
    let h
    try { h = parseHunks(patch.slice(patch.search(/^@@ -/m))) } catch { warn('unsupported'); continue }
    if (file.status === 'modified') add(target, file.file, { blocks: h.blocks }, line)
    else if (h.groups.length === 1 && !h.groups[0].i && !h.groups[0].j &&
        ['added', 'deleted'].includes(file.status) &&
        h.groups[0].rows.every(r => r.tag === (file.status === 'added' ? '+' : '-'))) {
      const data = h.groups[0].rows.map(r => r.crlf ? r.line.replace(/\n$/, '\r\n') : r.line).join('')
      add(target, file.file, file.status === 'added' ? { before: null, after: data } :
        { before: data, after: null }, line)
    } else warn('unsupported')
  }
}

// A deliberate three-version comparison is also useful for unlogged shell
// edits and tools without a supported session format. Caller supplies all text.
export function compareVersions(path, before, after) {
  if (!relativePath(path, '') || relativePath(path,'') !== path) throw new Error('unsafe')
  if (!checkedText(before) || !checkedText(after)) throw new Error('textLimit')
  if (before === after) throw new Error('identical')
  return { source: 'Three versions', root: '', label: '', warnings: {},
    turns: [{ number: 1, stamp: '', title: path, edits: [{ path, before, after, id: 1, line: 1 }] }] }
}
