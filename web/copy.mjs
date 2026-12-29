const REPO = 'https://github.com/PlacidusaxAlarak/keepmine'
const DEMO_NAME = 'scene.json'
const COMMAND = 'npx -y ' + REPO + '/releases/download/v' + VERSION + '/keepmine-' + VERSION + '.tgz'
let zh = new URLSearchParams(location.search).get('lang') === 'zh' ||
  (!location.search.includes('lang=') && navigator.language.startsWith('zh'))
function L(en, chinese) { return zh ? chinese : en }
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, s =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[s])
}
function button(key, title, classes = '', attrs = '') {
  return '<button type="button" data-act="' + key + '" class="' + classes + '" ' + attrs + '>' + title + '</button>'
}
function aria(title) { return 'aria-label="' + esc(title) + '" title="' + esc(title) + '"' }
function ext(url, title, classes = '') {
  return '<a target="_blank" rel="noopener noreferrer" class="' + classes + '" href="' + esc(url) + '">' + title + '</a>'
}
function why(reason) {
  const reasons = {
    usageFiles: ['Choose one or two session logs.', '请选择一份或两份会话日志。'],
    usageMixed: ['Choose logs from the same client.', '请使用同一客户端的两份记录。'],
    usageLimit: ['Use a log with up to 25,000 observations and 25,000 tool results.', '请选择观测数和工具结果数各不超过 25,000 的日志。'],
    noUsage: ['No supported counters or tool results. Try a Codex or Claude Code JSONL log.', '未找到支持的计数或工具结果。请使用 Codex 或 Claude Code 的 JSONL 日志。'],
    identical: ['Before and after are identical. Check both versions.', '修改前与修改后完全相同。请核对版本。'],
    ambiguous: ['Multiple possible locations. Left untouched.', '存在多个可能的位置，已保留当前内容。'],
    inconsistentGit: ['The recorded result matches its Git ID, but the reconstructed earlier version does not. Check the patch.', '补丁的目标版本已核实，但还原结果与原版本不符，请检查补丁。'],
    overlap: ['The edited lines or their context changed. Kept current text.', '目标行或上下文有变，已保留当前文本。'],
    already: ['Already matches the earlier text.', '已与原内容一致。'],
    held: ['Created in this turn. Removal is off by default.', '本轮新建，默认保留。'],
    unverifiedAdd: ['An existing file may have been overwritten. Deletion is blocked. You can save the logged copy.', '这条新增记录也可能来自覆盖已有文件。已禁止删除，可下载日志中的副本。'],
    boundary: ['This earlier change may belong to a different file at the same path. Left untouched.', '同一路径的文件可能已被替换，已保留较早的改动。'],
    laterPath: ['A later write and a creation, deletion or overwrite share this path. Kept the current state.', '这一路径有后续写入，还发生过新建、删除或覆盖。已保留当前状态。'],
    interleaved: ['Turn records are interleaved on this path. Review the file history.', '这一文件的不同轮次交错写入，请核对文件历史。'],
    laterWrite: ['This matches a later recorded change. Kept the current text.', '这里与后续写入记录相符，已保留当前内容。'],
    historyLimit: ['Too many later edits to check within the review limit. Left untouched.', '后续修改超出比对上限，已保留。'],
    changedCreation: ['This new file changed later. Removal blocked.', '新文件后来又被修改，已禁止移除。'],
    recreated: ['Another file now occupies this path. Kept it.', '同一路径已有其他内容，已保留。'],
    unloaded: ['Load the current file to compare.', '请载入当前文件进行比较。'],
    missing: ['The file is missing. No reverse patch for an edit.', '文件已缺失，无法对现有内容反向应用修改。'],
    noContext: ['Too little context for a unique undo.', '上下文不足，无法确定撤回位置。'],
    lineEnding: ['Mixed or unsupported line endings.', '换行符混用或格式不支持。'],
    complex: ['Too many changes for a bounded comparison.', '改动太多，超出比较上限。'],
    large: ['Large or binary records skipped', '已跳过超限或二进制记录'],
    unsupported: ['Unsupported receipts skipped', '已跳过格式不支持的记录'],
    unavailable: ['No reliable before/after data', '缺少可靠的前后内容'],
    failed: ['Failed, held or declined calls excluded', '已排除失败、暂存或拒绝的调用'],
    unconfirmed: ['Unconfirmed proposals excluded', '已排除未确认的提议'],
    moved: ['Renames excluded', '已排除重命名'],
    unsafe: ['Sensitive, unsafe or out-of-project paths excluded', '已排除敏感、异常或项目外路径'],
    broken: ['Malformed records skipped', '已跳过损坏的记录'],
    shell: ['Shell calls excluded. They may have changed files.', '未分析的终端调用可能也改动了文件。'],
    history: ['History rewrites present. Check turn order.', '检测到历史重写，请核对轮次。'],
    fileRead: ['Unreadable, linked or oversized files skipped', '已跳过无法读取、链接或超限文件'],
    readFailed: ['This file could not be read. Retry with an accessible UTF-8 file within the size limits.', '未能读取此文件。请核对访问权限、文件大小和 UTF-8 编码后重新载入。'],
    collision: ['File and folder names conflict. Check case and Unicode forms.', '文件或目录路径冲突。请检查大小写和 Unicode 形式。'],
    textLimit: ['Use a valid UTF-8 file under 2 MiB and 60,000 lines.', '请选择 2 MiB、60,000 行以内的 UTF-8 文件。'],
    logLimit: ['This input is too large. Try a shorter session or smaller patch.', '输入过大，请选择较短的会话或较小的补丁。'],
    mixedLog: ['This file mixes session formats or locations. Open one at a time.', '包含多种会话格式或目录，请分开导入。'],
    badPatch: ['Incomplete or unsupported unified diff. Try git diff --no-color.', '补丁不完整或格式不支持，请尝试 git diff --no-color。'],
    unsupportedPatch: ['Rename, binary, mode and combined diffs are unsupported.', '不支持重命名、二进制、模式变更及合并差异。'],
    unknownFormat: ['No recognized session or patch. Try a supported JSONL, JSON or .diff file.', '未识别会话或补丁。请使用支持的 JSONL、JSON 或 .diff 文件。'],
    invalidFile: ['Could not read that file as UTF-8 text.', '无法以 UTF-8 文本读取该文件。'],
    noFiles: ['No exact paths matched. Pick the project root or attach each file separately.', '没有匹配的路径。请选择项目根目录，或逐个载入文件。'],
    truncated: ['Preview shortened. Export includes the complete result.', '预览已截短，导出仍包含完整内容。']
  }
  return L(...(reasons[reason] || reasons.invalidFile))
}
function codeLine(text, type = ' ') {
  const raw = text.endsWith('\n') ? text.slice(0, -1).replace(/\r$/, '') : text
  return '<span class="code-row ' + (type === '+' ? 'plus' : type === '-' ? 'minus' : type === '=' ? 'later' : '') +
    '"><i>' + esc(type) + '</i><span>' + esc(displayText(raw.slice(0, 1600))) + (raw.length > 1600 ? ' …' : '') + '</span></span>'
}
function renderPatch(patch) {
  const lines = patch.split('\n')
  return '<pre class="patch" dir="ltr" tabindex="0">' + lines.slice(0, 1000).map(line => {
    if (/^(\+\+\+ |--- |diff --git |@@ |new file |deleted file |\\ )/.test(line))
      return '<span class="patch-head">' + esc(displayText(line.slice(0,1600))) + '</span>'
    return codeLine(line.slice(1), line[0] || ' ')
  }).join('') + (lines.length > 1000 ? esc(why('truncated')) : '') + '</pre>'
}
function quantity(n, name, plural, cn) { return n + L(' ' + (n === 1 ? name : plural), ' ' + cn) }
