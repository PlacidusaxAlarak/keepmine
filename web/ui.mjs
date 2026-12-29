const el = id => document.getElementById(id)
const modal = el('modal')
const main = el('main')
let review = null, noticeTimer, busy = false
function notice(text) {
  const box = el('toast')
  box.textContent = text
  box.classList.add('shown')
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => box.classList.remove('shown'), 4400)
}
function problem(text) {
  if (!modal.open) return notice(text)
  const status = el('problem')
  if (status) { status.hidden = false; status.textContent = text }
}
function renderShell() {
  document.documentElement.lang = zh ? 'zh-CN' : 'en'
  document.title = reading ? L('KeepMine — Recover a conversation','KeepMine — 找回对话') :
    L('KeepMine — Undo the AI edit. Keep yours.', 'KeepMine — 撤回 AI 的改动，保留你的。')
  el('top').innerHTML = '<div class="nav"><div class="brand">' + MARK + 'KeepMine</div>' +
    '<nav>' + (meter||reading ? button(reading?'readBack':'usageBack',icon('undo',14)+(review?L('Review','审阅'):L('Demo','演示')),'text-btn') :
      review ? button('home',icon('play',14)+L('Demo','演示'),'text-btn') : '') +
    button('lang',icon('language',17)+L('中文','EN'),'text-btn lang') +
    ext(REPO,icon('star',16) + '<span>' + L('Star on GitHub','GitHub 加星') + '</span>', 'btn star') + '</nav></div>'
  el('footer').innerHTML = '<span>KeepMine <code>v' + VERSION + '</code></span><div>' +
    button('privacy', L('Privacy & limits','隐私和限制'),'text-btn') +
    ext(REPO + '/tree/main/research', L('Research','调研依据') + icon('out',13)) +
    ext(REPO + (zh ? '/blob/main/README.zh-CN.md' : '#readme'), L('Docs','文档') + icon('out',13)) + '</div>'
}
function dialog(title, body, cls = '') {
  modal.className = cls
  modal.innerHTML = '<div class="dialog-top"><h2 id="dialog-title">' + title + '</h2>' +
    button('close',icon('close',19),'square',aria(L('Close','关闭'))) + '</div>' +
    '<div class="modal-content">' + body + '<div id="problem" role="alert" hidden></div></div>'
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
function codeBox(code) {
  return '<div class="command"><code>' + esc(code) + '</code>' +
    button('copyCode',icon('copy',16),'square',aria(L('Copy','复制'))) + '</div>'
}
function importDialog(paste = false) {
  const pick = button('browse',icon('upload',28) + '<strong>' +
    L('Choose a session or drop it here','选择会话文件，或拖放到这里') + '</strong><span>.jsonl &nbsp; .json &nbsp; .diff &nbsp; .patch</span>',
    'drop') + '<input type="file" id="log" accept=".txt,.json,.jsonl,.diff,.patch,.gz,.zst,.zstd" hidden>'
  const input = '<textarea id="paste" placeholder="' + L('Paste a unified diff or a session log…','粘贴 unified diff 或会话日志…') +
    '" autocomplete="off" autocapitalize="none" spellcheck="false" rows="8"></textarea>'
  dialog(L('Open a session','打开会话'),
    '<p>' + L('Start with the session that made the edit. Then choose the current project files to compare.',
      '先选择包含目标改动的会话，再选择项目的当前文件进行比对。') + '</p>' +
    (paste ? input : pick) +
    '<div class="import-row">' + button(paste ? 'open':'paste', (paste ? icon('open')+L('Choose file','选择文件') :
      icon('code')+L('Paste text','粘贴文本')), 'text-btn') +
      (paste ? button('readPaste',L('Compare','开始比较')+icon('arrow',15),'btn black') :
       button('sample',L('Use sample files','载入示例文件')+icon('arrow',14),'text-btn')) + '</div>' +
    button('three',icon('compare',18) + '<span><b>' + L('No log? Compare three versions', '没有日志？直接比较三个版本') +
      '</b><small>' + L('Before, after, and your current file', '修改前、修改后和你的当前文件') + '</small></span>' +
      icon('arrow',16),'three-link') +
    button('rescue',icon('history',18)+'<span><b>'+L('Can’t reopen a chat?','原会话打不开？')+
      '</b><small>'+L('Read messages from a large or damaged log','从过大或损坏的记录中找回对话')+'</small></span>'+
      icon('arrow',16),'three-link')+
    '<details><summary>' + L('Where are my logs?','在哪里找到日志？') + '</summary><div class="hints">' +
    '<b>Codex</b><code>~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl</code>' +
    '<b>Claude Code</b><code>~/.claude/projects/&lt;project&gt;/*.jsonl</code>' +
    '<b>Gemini CLI</b><code>~/.gemini/tmp/&lt;project&gt;/chats/session-*</code>' +
    '<b>OpenCode</b><code>opencode session export &lt;id&gt; &gt; session.json</code>' +
    '<b>Git</b><code>git show --format= --no-color --no-ext-diff --no-textconv --full-index HEAD &gt; turn.patch</code>' +
    '<p>' + L('Windows: replace ~ with %USERPROFILE%. On macOS press ⌘⇧G in the file dialog.',
      'Windows 下用 %USERPROFILE% 替换 ~。macOS 文件对话框按 ⌘⇧G 输入路径。') + '</p></div></details>' +
    '<details><summary>' + L('Original project path (optional)','原始项目路径（可选）') + '</summary><label for="root">' +
    L('For absolute paths in logs without a working directory, such as Gemini CLI.','日志缺少工作目录时用于匹配绝对路径，例如 Gemini CLI。') +
    '</label><input id="root" type="text" autocomplete="off" spellcheck="false" placeholder="/path/to/project"></details>' +
    '<div class="privacy-note">' + icon('shield',17) + L('Parsed here, in memory. No uploads or telemetry.',
      '只在当前页面内存中解析，不上传，不采集使用数据。') + '</div>')
}
function howDialog() {
  dialog(L('How KeepMine works','工作原理'), '<ol class="steps"><li><b>' +
    L('Find the turn','定位改动轮次') + '</b><p>' +
    L('KeepMine reads successful file edits from a local coding session, or uses an explicit Git diff. No prior hook or extra commit is needed.',
      '读取本地会话里成功的文件编辑记录，或直接使用 Git 差异。无需事先安装钩子或额外提交。') + '</p></li><li><b>' +
    L('Compare with today’s files','比对当前文件') + '</b><p>' +
    L('Full copies enable a three-way check. Partial patches need unique context. A later write in the same log can protect matching text even if it looks unchanged.',
      '有完整副本时对比三个版本，只有补丁时精确匹配上下文。同一会话后来又写回相同文字时，后续记录也能帮助保护它。') + '</p></li><li><b>' +
    L('Choose changes and export','逐项选择并导出') + '</b><p>' +
    L('Review the resulting patch or download a ZIP of proposed files. The app never writes to your project. Check and test the patch in a copy.',
      '核对结果补丁，或下载包含建议文件的 ZIP。应用不会写入原项目。请在副本中验证补丁。') +
    '</p></li></ol><div class="dialog-buttons">' + button('sample',L('Inspect demo files','检查演示文件'),'btn') +
    button('workspace',L('14-file example','14 文件示例'),'btn') +
    button('rewrites',L('Repeated writes','重复写入示例'),'btn') +
    button('open',icon('open')+L('Open session','打开会话'),'btn black') + '</div>')
}
function privacyDialog() {
  dialog(L('Privacy & limits','隐私与限制'), '<div class="prose"><p>' +
    L('Parsing and comparison run locally. No account, analytics, network requests for processing, or browser storage. Close this tab to clear the in-memory session. Downloaded files and the clipboard remain on your device.',
      '解析和对比均在本机完成。无需账号，不含统计、网络处理或浏览器存储。关掉标签页即可清空应用内存中的会话，已下载文件和剪贴板内容仍会保留。') +
    '</p><p>' + L('Treat logs, patches and ZIPs as private. They may contain code, paths or secrets. For sensitive work, use the offline release in a trusted browser profile.',
    '日志、补丁和 ZIP 可能包含代码、路径或密钥。请妥善保管，敏感项目建议使用离线版和可信浏览器环境。') +
    '</p><p>' + L('Only recorded changes can be compared. Shell effects, remote workspaces, moves and unlogged writes may be missing. A text match cannot prove authorship or that a change still works.',
    '只能对比已记录的修改。终端命令、远程工作区、重命名和未记录的写入可能缺失。文本匹配无法证明作者身份或程序正确性。') +
    '</p><p>' + L('UTF-8 only. For file edits, up to 512 MiB for JSONL, 64 MiB for JSON, 2 MiB per text file, 500 referenced files. Some private paths are blocked. Chat recovery reads up to 32 GiB of JSONL. Review every export before use.',
    '仅支持 UTF-8。文件改动审阅的 JSONL 上限 512 MiB，JSON 上限 64 MiB，文本文件上限 2 MiB，最多引用 500 个文件。部分敏感路径会被排除。找回对话可读取 32 GiB 以内的 JSONL，使用前请核对导出内容。') +
    '</p></div>' + ext(REPO+'/releases/latest', icon('download')+L('Get the offline release','下载离线版'),'btn black'))
}
function cliDialog() {
  dialog(L('Run in your project','在项目目录中运行'), '<p>' +
    L('Open a terminal in your project root with Node.js 20+ and npm. The first run downloads this version from GitHub Releases.',
    '需要 Node.js 20+ 和 npm。在项目根目录打开终端，首次运行会从 GitHub 发布页下载这个版本。') + '</p>' +
    codeBox(COMMAND + ' --recent') + '<p>' +
    L('Search paths and request excerpts across up to 12 matching Codex, Claude Code and Gemini CLI sessions. Referenced files load locally on 127.0.0.1.',
      '按文件名和需求片段，搜索同一项目最多 12 份 Codex、Claude Code 或 Gemini CLI 会话。只在本机读取相关文件，通过 127.0.0.1 打开。') +
    '</p><b>' + L('Open the latest session','查看最近一次会话') + '</b>' +
    codeBox(COMMAND + ' --latest') + '<p>' +
    L('Open the most recent supported Codex or Claude Code session for this exact folder.',
      '打开当前目录最近一份支持的 Codex 或 Claude Code 会话。') +
    '</p><b>' + L('Or specify one session','也可以指定一个会话') + '</b>' +
    codeBox(COMMAND + ' --session ./session.jsonl') +
    '<details><summary>'+L('Read a Git commit or inspect usage','读取 Git 提交或查看用量')+'</summary><p>'+
    L('Pipe a text diff for a trusted commit directly from Git. Review all changes in the commit.',
      '直接从 Git 传入可信提交的文本差异。请确认这次提交中的所有改动。')+'</p>'+
    codeBox('git show --format= --no-color --no-ext-diff --no-textconv --full-index HEAD | '+COMMAND+' --session -') +
    '<p>'+L('Changed the file again? With one trusted path, you can include both complete versions. Replace src/app.ts and keep the diff private.',
      '文件后来又改过？可以只选一个可信路径，带上两个完整版本。请替换 src/app.ts，并妥善保管差异内容。')+'</p>'+
    codeBox('git show --format= --no-color --no-ext-diff --no-textconv --full-index -U60000 HEAD -- src/app.ts | '+COMMAND+' --session -') +
    '<p>'+L('Inspect recent local counters without opening any project files.',
      '仅检查最近的本地计数，不打开项目文件。')+'</p>'+codeBox(COMMAND+' --usage --latest')+'</details>'+
    '<div class="privacy-note">' + icon('lock') + L('No agent hooks. No repository writes.', '不安装钩子，不写入仓库。') + '</div>')
}
function openWorkspaceSample() {
  const fixture=workspaceScenario()
  const s=parseSession(fixture.log)
  s.example=true
  getReview(s,fixture.files,1)
}
function openRewritesSample() {
  const session=parseSession(DEMO.rewrites)
  session.example=true
  getReview(session,new Map([['theme.css',DEMO.theme]]),1)
}
function getReview(session, files = new Map(), turnNumber, recent, skipped) {
  if (session===sample) session = { ...sample, example:true, warnings:{...sample.warnings} }
  const index = turnNumber === undefined ? session.turns.length - 1 : session.turns.findIndex(t => t.number === turnNumber)
  if (index < 0) {
    dialog(L('No supported edits','未找到支持的改动'), '<p>' +
      L('This session has no confirmed, supported text edits. Try another session or a Git patch. If it contains absolute paths, set the original project path when importing.',
        '未找到可确认的文本编辑。可换一个会话，或使用 Git 补丁。如果文件路径为绝对路径，请在导入时填写原始项目路径。') +
      '</p>' + warnings(session) + button('open',L('Try another file','换个文件'),'btn black'))
    return
  }
  stopMotion()
  if (modal.open) modal.close()
  const catalog = [session,...(recent?.others || [])]
  review = { session, files, index, file: 0, tab: 'blocks', skip: new Set(skipped), remove: new Set(),
    seen: new Set(), filter:'', sort:'record', recent, catalog, rows:indexTurns(catalog), drafts:new Map() }
  updateReadable(review,new Set(recent?.unreadable || session.unreadable))
  renderShell()
  renderReview()
  window.scrollTo(0,0)
  if (recent) findDialog()
}
function readSession(text, label = '') {
  const root = el('root')?.value.trim() || ''
  getReview(parseSession(text, { label, root }))
}
async function loadLog(file) {
  if (!file || busy) return
  if (/\.zst(d)?$/i.test(file.name)) return readingHelp(true)
  if (file.size<=rescueLimits.stream && (/\.gz$/i.test(file.name) ||
      /\.jsonl$/i.test(file.name) && file.size>limits.jsonl))
    return offerReading(file,L('Compressed logs and logs over 512 MiB cannot be used for patch review.',
      '压缩日志和超过 512 MiB 的日志无法用于补丁审阅。'))
  busy = true
  const field = el('log')
  const drop = document.querySelector('.drop')
  const title = drop?.querySelector('strong')
  const initial = title?.textContent
  if (drop) drop.disabled = true
  try {
    if (/\.jsonl$/i.test(file.name)) {
      if (file.size > limits.jsonl) throw new Error('logLimit')
      const parser = makeSessionReader({ label:file.name, root:el('root')?.value.trim() || '' })
      const decoder = new TextDecoder('utf-8',{ fatal:true })
      for (let offset=0;offset<file.size;offset+=limits.chunk) {
        const chunk=await file.slice(offset,offset+limits.chunk).arrayBuffer()
        if (field && !field.isConnected) return
        parser.push(decoder.decode(chunk,{ stream:true }))
        if (title) title.textContent = L('Reading locally','正在本地读取')+' '+Math.min(100,Math.round(100*(offset+chunk.byteLength)/file.size))+'%'
      }
      parser.push(decoder.decode())
      const session=parser.finish()
      if (!session.turns.length && ['Codex','Claude Code','Gemini CLI'].includes(session.source))
        return offerReading(file,L('This log has no supported completed file edits.','这份日志没有可供审阅的已完成文件改动。')+warnings(session))
      getReview(session)
    } else {
      if (file.size > limits.log) throw new Error('logLimit')
      const bytes=await file.arrayBuffer()
      if (field && !field.isConnected) return
      readSession(new TextDecoder('utf-8', { fatal:true }).decode(bytes),file.name)
    }
  } catch (e) {
    if (field && !field.isConnected) return
    if (/\.jsonl$/i.test(file.name) && file.size<=rescueLimits.stream && (e.message==='logLimit' || e instanceof TypeError))
      return offerReading(file,L('The file could not be read for edit review. Try extracting readable messages from individual lines.',
        '这份日志未能载入改动审阅。可以尝试逐行提取可读消息。'))
    problem(why(e.message))
  } finally {
    busy=false
    if (drop) drop.disabled=false
    if (title) title.textContent=initial
  }
}
function warnings(session) {
  const list = Object.entries(session.warnings)
  if (!list.length) return ''
  return '<details class="warnings"><summary>' + icon('warn',15) + L('Coverage notes','覆盖范围提醒') +
    ' (' + list.length + ')</summary><ul>' + list.map(([k,n]) => '<li>' + n + ' × ' + esc(why(k)) + '</li>').join('') + '</ul></details>'
}
async function attach(files, single) {
  if (!files.length || busy || !review) return
  const state = review
  const names = new Set(state.rows.flatMap(row=>row.paths))
  const selectedPath = state.plan.files[state.file].path
  const next = single ? new Map(state.files) : new Map()
  const unreadable = single ? new Set(state.unreadable) : new Set()
  busy = true
  try {
    if (single && files[0].name !== selectedPath.split('/').at(-1)) throw new Error('noFiles')
    if (single) next.delete(selectedPath)
    const incoming = new Map()
    for (const file of files) {
      const filePath = single ? selectedPath : file.webkitRelativePath.split('/').slice(1).join('/')
      if (!names.has(filePath)) continue
      incoming.set(filePath, incoming.has(filePath) ? null : file)
    }
    const encoder = new TextEncoder()
    let bytes = 0, matched = 0
    for (const text of next.values()) if (text) bytes += encoder.encode(text).length
    for (const [path,file] of incoming) {
      if (state !== review) return
      try {
        if (!file || file.size > limits.text || bytes + file.size > limits.totalText) throw new Error('textLimit')
        const contents = await file.arrayBuffer()
        if (contents.byteLength !== file.size) throw new Error('readFailed')
        next.set(path,decodeText(contents))
        unreadable.delete(path)
        bytes += file.size
        matched++
      } catch { unreadable.add(path) }
    }
    if (state !== review) return
    // Folder selection replaces the previous project, including on partial
    // failure. Never export a mixture of fresh files and stale copies.
    await prepareGitEvidence(state.session,next)
    if (state !== review) return
    updateReadable(state,unreadable)
    state.files = next; state.remove.clear(); state.seen.clear()
    renderReview()
    notice(!incoming.size ? why('noFiles') : quantity(matched,'file loaded','files loaded','个文件已载入') +
      (matched < incoming.size ? ' · ' + quantity(incoming.size-matched,'skipped','skipped','个已跳过') : ''))
  } catch (e) { problem(why(e.message)) } finally { busy = false }
}
function renderReview(recompute=true) {
  const r = review, s = r.session, t = s.turns[r.index]
  if (recompute || !r.plan) r.plan = planTurn(t,r.files,r)
  const p=r.plan
  r.file = Math.min(r.file, p.files.length - 1)
  const f = p.files[r.file]
  r.seen.add(f.path)
  const manual=s.source==='Three versions', git=s.source==='Git patch'
  const sourceName=manual?L('Three versions','三个版本'):git?L('Git patch','Git 补丁'):s.source
  const title=manual?L('Compare versions','对比三个版本'):git?L('Review a Git change','审阅 Git 改动'):L('Undo a turn','按轮次撤回')
  const historyLabel=manual||git?L('Input','输入'):L('Edit history','修改历史')
  const records=r.rows.filter(row=>row.paths.includes(f.path)).length
  const history=records>1?'<div class="history-link"><span>'+
    quantity(records,'turn on this file','turns on this file','轮涉及此文件')+
    (f.laterTurns?.length?' · '+quantity(f.laterTurns.length,'later turn','later turns','轮后续写入'):'')+
    '</span>'+button('fileHistory',icon('history',14)+L('File history','文件历史'),'text-btn')+'</div>':''
  const isLoaded = f.current !== undefined
  const original = f.edits.find(e => typeof e.before === 'string')
  const snapshot = [...f.edits].reverse().find(e => typeof e.after === 'string')
  const choices = s.turns.map((entry,i) => {
    const number = L('Turn ','第 ') + entry.number + L('',' 轮')
    const date = localTime(entry.stamp) ? ' · ' + localTime(entry.stamp) : ''
    return '<option value="' + i + '" ' + (r.index===i?'selected':'') + '>' +
      esc(manual?entry.edits[0].path:git?sourceName+' · '+quantity(p.files.length,'file','files','个文件'):
        number + ' · ' + (entry.title || entry.edits[0].path) + date) + '</option>'
  }).reverse().join('')
  const header = '<section class="desk-head"><div><div class="eyebrow">' + esc(sourceName) +
    (r.catalog.length>1 ? ' · ' + L('Session ','会话 ') + (r.catalog.indexOf(s)+1) : '') +
    (s.example?' · '+L('Synthetic example','模拟示例'):'') +
    (s.onePath?' · '+L('Single path','限定单个路径'):'') +
    ' <span>·</span> ' + L('Read-only review','只读审阅') + '</div><h1>' +
     title + '</h1></div><div class="tool-row">' +
    button('open',icon('open')+(manual||git?L('Open another','切换输入'):L('Switch session','切换会话')),'btn') +
    button('folder',icon('open')+L('Load project folder','载入项目文件夹'),'btn black') +
    '</div></section><div class="toolbar"><label for="turns">' + historyLabel + '</label>' +
    '<select id="turns" dir="auto" aria-label="' + historyLabel + '"'+(manual||git?' disabled':'')+'>' + choices + '</select>' +
    (r.rows.length>1 || r.recent ? button('find',icon('search')+'<span>'+L('Find turn','查找轮次')+'</span>',
      'btn find-turn',aria(L('Find turn (/)','查找轮次 (/)'))) : '') +
    '<input type="file" id="folder" hidden webkitdirectory multiple><input type="file" id="current" hidden></div>' +
    warnings(s)
  let body = ''
  if (f.edits[0]?.indexStatus==='different') body+='<p class="caution">'+
    L('This file has different bytes from both Git versions. Only unique context matches can be proposed.',
      '当前文件与补丁的前后版本字节均不同，只会建议可根据上下文唯一定位的改动。')+'</p>'
  if (f.edits[0]?.indexStatus==='wholeDiff') body+='<p class="context-base">'+icon('checkCircle',16)+
    L('Both versions in the diff match their Git IDs. Checking later edits against the current file.',
      '补丁包含的两个版本都已核对 Git 对象 ID，已与当前文件比对后续改动。')+'</p>'
  if (f.edits[0]?.indexStatus==='unavailable') body+='<p class="caution">'+
    L('This browser could not check Git object IDs. Using exact context matches.',
      '此浏览器无法校验 Git 对象 ID，将按上下文精确匹配。')+'</p>'
  if (!isLoaded) body += '<div class="attach-note"><strong>' +
    L('Compare with the current file','请比对当前文件') + '</strong><p>' +
    (r.unreadable.has(f.path) ? why('readFailed') : L('Only recorded changes are visible. Load the current version to check for later edits.',
      '当前仅显示有记录的改动。载入现有版本才能检查后续修改。')) +
    '</p><div class="tool-row">' + button('current',icon('open')+L('Choose current file','选择当前文件'),'btn') +
    (!r.unreadable.has(f.path) && f.edits.at(-1).after === null ? button('missing',L('This path is missing','确认这个文件已不存在'),'btn'):'') +
    '</div></div>'
  if (r.tab === 'blocks') {
    const changeable = f.actions.filter(a => !a.reason)
    if (changeable.length > 1 || p.files.length>1 && changeable.length) {
      const off = changeable.every(a => a.selected)
      body += '<div class="bulk">' +
        (p.files.length>1?button('onlyThis',L('Select only this file','只选此文件'),'text-btn'):'') +
        button('bulk',off ? L('Deselect file','取消选中此文件') :
        L('Select available changes','选择可撤回的改动'),'text-btn','data-off="'+off+'"') + '</div>'
    }
    const maxVisible = r.limit || 80
    body += f.actions.slice(0,maxVisible).map(a => {
      const h = a.block, key = 'data-id="'+a.id+'"'
      const available = !a.reason, checked = a.selected
      const added = f.edits.find(e => e.id === +a.id.split(':')[0])?.before === null
      const status = available ? checked ? L('In patch','已选中') : L('Skipped','未选中') :
        a.reason === 'already' ? L('Unchanged','无需变更') : L('Held','已保留')
      const next = a.protectedBy && r.rows.find(row => r.catalog[row.group]===s &&
        s.turns[row.index].number===a.protectedBy && row.paths.includes(f.path))
      const jump = next ? button('pick',L('See turn '+a.protectedBy,'查看第 '+a.protectedBy+' 轮')+icon('arrow',14),
        'text-btn','data-group="'+next.group+'" data-i="'+next.index+'" data-file="'+next.paths.indexOf(f.path)+'"') : ''
      const info = !available ? '<div class="block-note">' + icon(a.reason==='already'?'check':'lock',15) +
        '<span>' + esc(why(a.reason)) + '</span>' + (a.reason === 'held' ?
        button('remove',L('Review removal','审阅移除操作'),'text-btn',key) : jump) + '</div>' :
        (added ? '<div class="block-note">' + icon('warn') + L('This patch removes a file.','此补丁将移除文件。') +
        button('hold',L('Keep file','保留此文件'),'text-btn',key) + '</div>' : '')
      const take = h.old.length && !checked ? button('copyEarlier',icon('copy',13) + L('Copy earlier text','复制原文'),
        'text-btn copy-earlier',key) : ''
      const rows = (list, type) => list.slice(0,100).map(text => codeLine(text,type)).join('') +
        (list.length > 100 ? '<span class="patch-head">' + esc(why('truncated')) + '</span>' : '')
      const around = side => a.context ? a.context[side].map(r => codeLine(r.line,r.later?'=':' ')).join('') :
        rows(side==='left'?h.left?.slice(-2)||[]:h.right?.slice(0,2)||[],' ')
      const nearby = a.nearby ? '<p class="nearby-note">' + (a.context?.highlighted ?
        L('= marks nearby lines edited later. This change keeps those lines. Check that they still work together.',
          '等号标出附近后来改过的行。这一项会保留它们，请检查前后逻辑是否仍然一致。') :
        L('This change is close to a later edit. Check both together in the final patch.',
          '附近还有后续改动，请在最终补丁中一起核对。')) + '</p>' : ''
      const excerpt = a.excerpt ? '<div class="held-context"><strong>' +
        L('Current file · line ','当前文件 · 第 ') + (a.excerpt.start+1) + L('',' 行') +
        '</strong>' + (a.excerpt.lines.length ? '<pre class="patch" dir="ltr" tabindex="0">' +
          rows(a.excerpt.lines,' ') + '</pre>' : '<p>' +
          L('No lines remain between these markers.','两处上下文之间已无内容。') + '</p>') + '</div>' : ''
      return '<article class="block ' + (available?'':'blocked') + '"><div class="block-head">' +
        button('block','<span class="box">'+(checked ? icon('check',13) : available?'':icon('lock',12))+'</span>'+
          status,'select-block '+(checked?'on':''), key+' aria-pressed="'+checked+'" '+(!available?'disabled':'')) + take +
        '<code>' + (a.pos!==undefined ? L('Line ','行 ') + (a.pos+1)+' · ' : '') +
        (s.source==='Git patch' ? 'Git' : s.source==='Three versions' ? L('Manual','手动指定') : L('Record ','记录 ') + a.line) + '</code></div>' +
        '<pre class="patch" dir="ltr" tabindex="0">' + around('left') +
        rows(h.now,'-') + rows(h.old,'+') + around('right') + '</pre>' + nearby + excerpt + info + '</article>'
    }).join('')
    if (f.actions.length > maxVisible) body += button('more', L('Show more changes','显示更多改动')+' ('+maxVisible+'/'+f.actions.length+')','btn')
  } else if (r.tab === 'result' || r.tab === 'live') {
    const content = r.tab === 'live' ? f.current : f.proposed
    body += typeof content === 'string' ?
      '<pre class="patch result" tabindex="0">' + esc(displayText(content.slice(0,150000))) +
      (content.length>150000 ? '\n… '+esc(why('truncated')) : '') + '</pre>' :
      '<p class="empty">' + L('No output file.','无输出文件。') + '</p>'
  } else body += f.patch ? renderPatch(f.patch) : '<p class="empty">' +
    L('No patch for this file.','此文件没有补丁。') + '</p>'
  const tabs = [['blocks',L('Changes','可撤回项')],['live',L('Current','当前')],['result',L('Result','结果文件')],['diff',L('Patch','补丁')]]
  const snapshots = (original || snapshot) ? '<div class="snapshots">' +
    '<span>' + (['matched','wholeDiff'].includes(f.edits[0]?.indexStatus) ?
      L('Both Git object IDs match','已核对两个 Git 对象 ID') : manual||git?L('Input copies','输入副本'):L('Logged copies','日志中的副本')) + '</span>' +
    (original ? button('original',icon('download',14)+L('Before','修改前'),'text-btn','data-n="'+original.id+'"') : '') +
    (snapshot ? button('snapshot',icon('download',14)+L('After','修改后'),'text-btn','data-n="'+snapshot.id+'"') : '') +
    '</div>' : ''
  const summary = quantity(p.selected, 'change', 'changes', '处改动') + ' · ' +
    quantity(p.changed,'file','files','个文件')
  main.innerHTML = header + '<section class="desk">'+fileList(r)+'<div class="review-panel">' +
    '<div class="file-title">' + icon('file') + '<bdi>'+esc(f.path)+'</bdi>' +
    (isLoaded ? button('current',icon('open',14)+L('Reload','重新载入'),'text-btn'): '') +
    '</div>'+history+'<div class="tabbar"><div class="segment">' +
    tabs.map(([key,name]) => button('tab',name,r.tab===key?'active':'','data-tab="'+key+'" aria-pressed="'+(r.tab===key)+'"')).join('') +
    '</div>' + (r.tab==='blocks' ? '<small>' + L('− after  /  + before','− 修改后  /  + 修改前') + '</small>' : '') +
    '</div><div class="block-list">' + body + '</div>' + snapshots + '</div>' +
    '<div class="desk-bottom"><div><b>' + summary + '</b><span>' +
    (p.blocked ? quantity(p.blocked,'item held','items held','项已保留') : L('No held items','无保留项')) + '</span></div>' +
    button('export',icon('download')+L('Review export','检查并导出'),'btn orange',p.patch?'':'disabled') +
    '</div></section><div class="under"><span>' + icon('shield') +
    L('No changes to your project or Git index. Check the patch before applying it.',
      '未改动项目或 Git 暂存区。应用前请核对补丁。') + '</span>' +
    button('how',L('How it works', '工作原理') + icon('arrow',15),'text-btn') + '</div>'
}
function currentPlan() { return review?.plan || demoPlan }
function exportDialog() {
  const p = currentPlan()
  if (!p?.patch) return
  const removing = p.files.filter(f => f.patch && f.proposed === null)
  const hiddenChanges=review?fileEntries(review).hiddenChanges:0
  const unvisited = review ? p.files.filter(f => f.patch && !review.seen.has(f.path)).length : 0
  dialog(L('Review export','核对导出内容'),
    '<p>' + (review ? '' : L('Demo files only. ', '仅含演示文件。')) +
    quantity(p.changed,'file','files','个文件') + ' · ' +
    quantity(p.selected,'change','changes','处修改') + ' · ' + quantity(p.blocked,'item held','items held','项已保留') + '</p>' +
    (p.nearby?'<p class="caution">'+quantity(p.nearby,'selected change near later edits','selected changes near later edits',
      '处选中内容靠近后续改动')+L('. Test them together.','，请一起测试。')+'</p>':'')+
    (hiddenChanges?'<p class="caution">'+quantity(hiddenChanges,'selected file outside the current filter',
      'selected files outside the current filter','个选中文件不在当前筛选范围内')+'</p>':'')+
    (unvisited ? '<p class="caution">' + quantity(unvisited,'changed file not yet viewed','changed files not yet viewed','个改动文件尚未查看') + '</p>' : '') +
    (removing.length ? '<p class="caution">' + icon('warn')+L('Removes ','将移除 ') +
      esc(removing.map(f=>f.path).join(', ')) + '</p>' : '') +
    (displayText(p.patch) !== p.patch ? '<p class="caution">' +
      L('Controls are shown as ⟦U+…⟧. Copies and downloads retain the actual characters.',
      '预览中控制字符显示为 ⟦U+…⟧。复制和下载仍会保留实际字符。') + '</p>' : '') +
    '<div class="export-diff">'+renderPatch(p.patch)+'</div>' +
    '<div class="dialog-buttons">' + button('copyPatch',icon('copy',15)+L('Copy','复制'),'btn') +
    button('savePatch',icon('download',16)+'undo.patch','btn') +
    button('zip',icon('download',16)+L('Download ZIP','下载 ZIP'),'btn black') + '</div>' +
    '<p class="footnote">' + L('ZIP includes proposed files, the patch and a review record listing all paths in this turn. Keep it private. In a project copy, check before applying.',
      'ZIP 包含建议文件、补丁和列出本轮全部路径的审阅记录，请妥善保管。应用前先在项目副本中运行检查。') + '</p>' +
    codeBox('git apply --check undo.patch') +
    '<details><summary>' + L('Has anything changed since preview?', '预览后文件又变了吗？') + '</summary><p>' +
    L('Extract your own ZIP outside the project. From your project root, point this command at the extracted review.json. It checks the original bytes, proposed files and exact patch.',
      '将自己的 ZIP 解压到项目外。在项目根目录里把命令中的路径改为解压后的 review.json，核对项目原文、结果文件和补丁。') +
    '</p>' + codeBox(COMMAND + ' --verify ../keepmine/review.json') + '</details>' +
    '<details><summary>'+L('After checking','检查通过后')+'</summary><p>'+
    L('If the patch looks right and the file contents have not changed, apply it in the copy and run your tests.',
      '确认补丁和文件版本无误后，在副本中应用并运行测试。')+'</p>' +
    codeBox('git apply undo.patch') + '</details>','wide')
}
function download(blob,name) {
  const url = URL.createObjectURL(blob instanceof Blob ? blob : new Blob([blob], { type: 'application/octet-stream' }))
  const link = document.createElement('a')
  link.download = name; link.href = url; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
async function copyText(text,button) {
  try {
    await navigator.clipboard.writeText(text)
    const original = button.innerHTML
    button.innerHTML = icon('check',16) + L('Copied','已复制')
    setTimeout(() => button.innerHTML = original, 1500)
  } catch {
    const area = document.createElement('textarea')
    area.value = text;area.readOnly = true
    button.parentElement.after(area);area.select()
    problem(L('Use Ctrl+C or ⌘C to copy the selection.', '请使用 Ctrl+C 或 ⌘C 复制选中内容。'))
  }
}
function dispatch(buttonEl) {
  const data = buttonEl.dataset, key = data.act
  if (busy && key !== 'close' && key!=='readCancel') return problem(L('Reading local files…','正在读取本地文件…'))
  if (reading && !['lang','close','privacy','copyCode'].includes(key)) return readingAction(key,data,buttonEl)
  if (meter && !['lang','close','privacy','copyCode'].includes(key)) return meterAction(key,data)
  switch (key) {
    case 'usage': return showUsage()
    case 'rescue': return startReading()
    case 'readInstead': {
      const file=buttonEl.fileToRead
      startReading()
      return readBrowserLog(file)
    }
    case 'find': return findDialog()
    case 'fileHistory': return findDialog(review.plan.files[review.file].path)
    case 'rewrites': return openRewritesSample()
    case 'pick': return chooseTurn(+data.group,+data.i,+data.file)
    case 'open': return importDialog()
    case 'paste': return importDialog(true)
    case 'three': return threeDialog()
    case 'versionFile': return el('use-'+data.field).click()
    case 'fillExample': return nearbyExample(false)
    case 'compareVersions': return runVersions()
    case 'readPaste': return readSession(el('paste').value)
    case 'workspace': return openWorkspaceSample()
    case 'sample': return getReview(sample,new Map([[DEMO_NAME,DEMO.current]]),1)
    case 'inspect': return getReview(sample,new Map([[DEMO_NAME,demo.conflict?DEMO.conflict:DEMO.current]]),
      sample.turns[demo.index].number,undefined,demo.skip)
    case 'browse': return el('log').click()
    case 'folder': return el('folder').click()
    case 'current': return el('current').click()
    case 'how': return howDialog()
    case 'cli': return cliDialog()
    case 'privacy': return privacyDialog()
    case 'lang':
      zh = !zh; renderShell()
      if (meter) return renderUsage()
      if (reading) return renderReading()
      return review ? renderReview(false) : renderDemo()
    case 'home':
      dialog(L('Clear this review?','清空当前审阅？'),'<p>' +
        L('Going back to the demo clears this session and your selections from the page.',
          '返回演示将清空本页中的会话和选择。') + '</p><div class="dialog-buttons">' +
        button('close',L('Cancel','取消'),'btn')+button('clear',L('Back to demo','返回演示'),'btn black')+'</div>')
      return
    case 'clear': modal.close(); review = null; renderShell(); renderDemo(); return
    case 'close': return modal.close()
    case 'export': return exportDialog()
    case 'copyCode': return copyText(buttonEl.previousElementSibling.textContent,buttonEl)
    case 'copyPatch': return copyText(currentPlan().patch,buttonEl)
    case 'savePatch': return download(currentPlan().patch,'undo.patch')
    case 'zip':
      buttonEl.disabled = true
      return reviewZip(review?.session || sample,review ? review.session.turns[review.index] : sample.turns[demo.index],currentPlan())
        .then(blob => download(blob,'keepmine.zip'))
        .catch(e => problem(globalThis.crypto?.subtle ? why(e.message) : L('ZIP verification needs HTTPS or the offline release.', 'ZIP 校验需要 HTTPS 或离线版。')))
        .finally(() => { buttonEl.disabled=false })
  }
  if (!review) return demoAction(key,data)
  const r = review, f = r.plan.files[r.file]
  switch (key) {
    case 'block':
      if (r.skip.has(data.id)) r.skip.delete(data.id)
      else r.skip.add(data.id)
      break
    case 'onlyThis':
      r.skip.clear(); r.remove.clear()
      for(const file of r.plan.files) if (file!==f) for (const a of file.actions) r.skip.add(a.id)
      break
    case 'allFiles':
      r.skip.clear();r.remove.clear()
      break
    case 'bulk':
      for (const a of f.actions.filter(a => !a.reason)) {
        if (data.off === 'true') r.skip.add(a.id)
        else r.skip.delete(a.id)
      }
      break
    case 'copyEarlier': {
      const action = f.actions.find(a => a.id === data.id)
      return copyText(action.block.old.join(''),buttonEl)
    }
    case 'hold':
      r.remove.delete(data.id)
      break
    case 'remove':
      return dialog(L('Include a file deletion?', '在补丁中移除文件？'), '<p><bdi>' +
        esc(f.path) + '</bdi></p><p>' + L('The file matches its recorded creation after any selected edits are unwound. Applying the exported patch will delete it. KeepMine itself only previews the patch.',
          '撤回所选改动后，该文件与新建时内容一致。应用导出的补丁将删除此文件，KeepMine 本身只提供预览。') +
        '</p><div class="dialog-buttons">' + button('close',L('Keep it','保留文件'),'btn')+
        button('allow',L('Include deletion','包含删除操作'),'btn orange','data-id="'+data.id+'"') + '</div>')
    case 'allow':
      r.remove.add(data.id);r.skip.delete(data.id);modal.close()
      break
    case 'missing':
      r.files.set(f.path,null)
      break
    case 'original':
    case 'snapshot': {
      const edit = f.edits.find(e => e.id === +data.n)
      const text = key === 'original' ? edit.before : edit.after
      return download(zipEntries([['files/'+f.path,text]]), 'keepmine-' + key + '.zip')
    }
    case 'nextFile':
    case 'file': r.file = +data.n; r.limit=80; break
    case 'more': r.limit=(r.limit||80)+80; break
    case 'tab': r.tab = data.tab; break
    default: return
  }
  const scroll = document.querySelector('.file-rows')?.scrollTop
  const blocks = document.querySelector('.block-list')?.scrollTop
  renderReview(!['file','nextFile','tab','more'].includes(key))
  document.querySelector('.file-rows').scrollTop = scroll || 0
  if (key==='nextFile') document.querySelector('.chosen-file')?.scrollIntoView({block:'nearest'})
  if (!['file','nextFile','tab'].includes(key)) document.querySelector('.block-list').scrollTop = blocks || 0
}
document.addEventListener('click', event => {
  const hit = event.target.closest('button[data-act]')
  if (!hit || hit.disabled) return
  try {
    const keyboard = event.detail === 0
    dispatch(hit)
    if (keyboard && !modal.open && !hit.isConnected) {
      const next = Array.from(document.querySelectorAll('button[data-act]')).find(candidate =>
        ['act','id','n','tab'].every(k => candidate.dataset[k] === hit.dataset[k]))
      next?.focus({ preventScroll: true })
    }
  } catch (e) { problem(why(e.message)) }
})
document.addEventListener('change', event => {
  const field = event.target
  if (field.id==='rescue-input') {
    readBrowserLog(field.files[0])
    field.value=''
    return
  }
  if (field.id==='usage-input' || field.id==='usage-comparison') {
    loadUsage([...field.files],field.id==='usage-comparison')
    field.value=''
    return
  }
  if (field.dataset.version) return versionFile(field.dataset.version,field.files[0])
  if (field.id === 'turns') {
    chooseTurn(review.catalog.indexOf(review.session),+field.value)
  }
  if (field.id === 'log') { loadLog(field.files[0]); field.value='' }
  if (field.id === 'folder' || field.id === 'current') {
    attach([...field.files],field.id === 'current'); field.value=''
  }
})
document.addEventListener('dragover', e => {
  if (!e.dataTransfer?.types.includes('Files')) return
  e.preventDefault()
  document.querySelector('.drop')?.classList.add('dragging')
})
document.addEventListener('dragleave', () => document.querySelector('.drop')?.classList.remove('dragging'))
document.addEventListener('drop', e => {
  e.preventDefault()
  document.querySelector('.drop')?.classList.remove('dragging')
  if (!e.dataTransfer?.files.length || modal.open && !el('log')) return
  if (meter) return loadUsage([...e.dataTransfer.files],false)
  if (reading) return e.dataTransfer.files.length===1?readBrowserLog(e.dataTransfer.files[0]):
    notice(L('Choose one session file at a time.','请一次选择一个会话文件。'))
  if (review && !modal.open) return notice(L('Use Open session or Load project folder.', '请使用「切换会话」或「载入项目文件夹」。'))
  if (!modal.open) importDialog()
  loadLog(e.dataTransfer.files[0])
})
modal.addEventListener('click', e => {
  if (e.target !== modal) return
  const b=modal.getBoundingClientRect()
  if(e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom) modal.close()
})
document.addEventListener('input',e => { if (versions.includes(e.target.id)) uploaded.delete(e.target.id) })
modal.addEventListener('close', () => { if(!modal.open){modal.replaceChildren(); uploaded.clear()} })
renderShell()
const bootNode = el('local-data')
let bootText = bootNode.textContent
bootNode.remove()
if (bootText !== 'null') {
  const boot = JSON.parse(bootText)
  bootText = ''
  if (boot.recovery) startReading(boot.recovery,boot.example)
  else if (boot.profiles) showUsage(boot.profiles,boot.example)
  else getReview(boot.session,new Map(boot.files),boot.turn,boot.recent)
} else if (location.hash === '#sample') getReview(sample,new Map([[DEMO_NAME,DEMO.current]]),1)
else if (location.hash === '#conflict') getReview(sample,new Map([[DEMO_NAME,DEMO.conflict]]),1)
else if (location.hash === '#workspace') openWorkspaceSample()
else if (location.hash === '#nearby') nearbyExample(true)
else if (location.hash === '#rewrites') openRewritesSample()
else if (location.hash === '#usage') showUsage()
else if (location.hash === '#rescue') startReading()
else {
  renderDemo()
  if (location.hash === '#open') importDialog()
  if (location.hash === '#cli') cliDialog()
}
