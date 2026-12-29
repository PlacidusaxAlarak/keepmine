// Reading copy, separate from recovery patches and usage data. The only
// exports are a private text selection and a counts-only inspection report.
let reading = null
const readPageSize=60
function readableSize(n) {
  const unit=n>=1024**3?3:n>=1024**2?2:n>=1024?1:0
  return fmtCount(n/1024**unit)+' '+['B','KiB','MiB','GiB'][unit]
}
function rescuePosition(at) {
  const doc=reading.profile.format==='document'
  return L(doc?'Entry ':'Line ','第 ')+fmtCount(at)+L('',doc?' 条':' 行')
}
function rescueRole(role) { return role==='request'?L('Request','用户请求'):L('Reply','助手回复') }
function rescueLabel(type) {
  return {
    request:L('Requests','用户请求'), reply:L('Replies','助手回复'), unknown:L('Unrecognized JSON','未知格式的有效 JSON'),
    filtered:L('Other records','其他记录'), blank:L('Blank lines','空行'), nul:L('Contains NUL bytes','含空字节'),
    encoding:L('Invalid UTF-8','UTF-8 解码失败'), malformed:L('Malformed JSON','JSON 格式损坏'),
    oversize:L('Line over 4 MiB','单行超过 4 MiB'),longText:L('Text too long or invalid','文本过长或编码异常')
  }[type]
}
function rescueProblems(counts) {
  return counts.nul+counts.encoding+counts.malformed+counts.oversize+counts.longText
}
function startReading(profile,example=false) {
  if (!profile) { profile=rescueExample(zh); example=true }
  if (modal.open) modal.close()
  stopMotion()
  reading={profile,example,selected:rescuePicks(profile),query:'',filter:'all',active:profile.messages[0]?.at}
  renderShell()
  renderReading()
  window.scrollTo(0,0)
}
function recordStrip(profile) {
  const segments=profile.bins.map(flag=>['other','saved','damage'][flag])
  return '<div class="reading-strip" aria-hidden="true">'+segments.map(x=>'<i class="'+x+'"></i>').join('')+'</div>'
}
function renderReading() {
  const r=reading, p=r.profile, c=p.counts, n=p.messages.length
  const label=L('Search retained text','搜索保留的文字')
  const total=quantity(p.records,p.format==='lines'?'line':'entry',p.format==='lines'?'lines':'entries',
    p.format==='lines'?'行':'条记录')
  const problems=rescueProblems(c)
  const limitNote=p.omitted?'<p class="caution">'+quantity(p.omitted,'message outside the reading limit',
    'messages outside the reading limit','条消息超出保留上限')+L('. Showing the beginning and the most recent messages.',
    '。当前只保留开头和最近的消息。')+'</p>':''
  main.innerHTML='<section class="rescue"><div class="desk-head"><div><div class="eyebrow">'+esc(p.source)+
    ' · '+(r.example?L('Synthetic example','模拟示例'):L('Local copy','本地副本'))+
    '</div><h1>'+L('Recover a conversation','找回对话')+'</h1></div><div class="tool-row">'+
    (!r.example?button('rescueDemo',L('Try example','查看示例'),'text-btn'):'')+
    button('readHelp',icon('help',16)+L('Formats','格式说明'),'text-btn')+
    button('rescueFile',icon('open',17)+L('Open log','打开日志'),'btn black')+
    '<input hidden type="file" id="rescue-input" accept=".jsonl,.json,.gz,.zst,.zstd"></div></div>'+
    '<p class="reading-intro">'+L('Drop a local log here. Find the original request and take selected messages into your next session.',
      '将本地日志拖到这里。找回最初的要求，选出想带到下一次会话的文字。')+'</p>'+
    '<div id="read-progress" hidden role="status"></div><p id="read-error" class="caution" role="alert" hidden></p>'+
    '<section class="reading-recap"><div class="recap-line"><h2>'+quantity(n,'message retained','messages retained','条消息已保留')+
    '</h2><span>'+readableSize(p.bytes)+(p.compression!=='plain'?L(' decoded',' 解压后'):'')+' · '+total+'</span>'+
    button('diagnosis',L('Inspect records','核对记录')+icon('arrow',14),'text-btn')+'</div>'+recordStrip(p)+
    '<div class="read-key"><span><i class="saved"></i>'+quantity(c.request,'request','requests','条请求')+' · '+
    quantity(c.reply,'reply','replies','条回复')+'</span><span><i class="damage"></i>'+
    quantity(problems,'damaged or oversized','damaged or oversized','条损坏或超限')+'</span><span><i class="other"></i>'+
    quantity(c.filtered+c.unknown+c.blank,'other record','other records','条其他记录')+'</span></div>'+
    limitNote+'</section><div class="reading-panel"><aside class="reading-index"><div class="read-search">'+icon('search',16)+
    '<input id="read-query" type="search" autocomplete="off" spellcheck="false" maxlength="150" placeholder="'+label+
    '" aria-label="'+label+'" value="'+esc(r.query)+'"></div><div class="read-filters">'+
    [['all',L('All','全部')],['request',L('Requests','请求')],['selected',L('Selected','已选')]].map(([id,name])=>
      button('readFilter',name,'','data-filter="'+id+'" aria-pressed="'+(r.filter===id)+'"')).join('')+
    '<span id="read-hits" role="status"></span></div><div id="read-messages"></div></aside>'+
    '<div class="reading-message" id="read-active"></div><div class="read-bottom" id="read-bottom"></div></div>'+
    '<div class="under"><span>'+icon('shield',16)+L('Only the text you choose is exported. Keep it private. The original file is untouched.',
      '只导出你选择的文字，请妥善保管。原文件保持不变。')+'</span>'+
    button('readHelp',L('What can be recovered?','能找回哪些内容？')+icon('arrow',14),'text-btn')+'</div></section>'
  el('read-query').addEventListener('input',event=>{r.query=event.target.value;refreshReading(true)})
  refreshReading()
}
function refreshReading(reset=false) {
  const r=reading
  const term=r.query.trim().toLowerCase()
  const matches=r.profile.messages.filter(m=>
    (r.filter==='all'||m.role===r.filter||r.filter==='selected'&&r.selected.has(m.at)) &&
    (!term || m.text.toLowerCase().includes(term)))
  if (reset || !matches.some(m=>m.at===r.active)) r.active=matches[0]?.at
  r.matches=matches
  const index=matches.findIndex(m=>m.at===r.active)
  const page=Math.max(0,Math.floor(index/readPageSize)),pages=Math.ceil(matches.length/readPageSize)
  const start=page*readPageSize
  el('read-hits').textContent=fmtCount(matches.length)
  for (const b of document.querySelectorAll('[data-act="readFilter"]')) b.setAttribute('aria-pressed',b.dataset.filter===r.filter)
  const list=el('read-messages')
  const oldScroll=reset || page!==r.page?0:list.querySelector('.read-list')?.scrollTop||0
  r.page=page
  list.innerHTML='<div class="read-list">'+matches.slice(start,start+readPageSize).map(m=>{
    const active=m.at===r.active, keep=r.selected.has(m.at)
    const snippet=displayText(m.text.slice(0,180)).trim()
    return button('viewMessage','<span class="read-meta">'+rescueRole(m.role)+' · '+rescuePosition(m.at)+
      (keep?'<span class="picked">'+icon('check',14)+L('Selected','已选')+'</span>':'')+'</span>'+
      '<bdi dir="auto">'+esc(snippet)+'</bdi>','read-row','data-at="'+m.at+'" aria-pressed="'+active+'"')
  }).join('')+'</div>'+(pages>1?'<div class="read-pages">'+
    button('readPage',L('Previous','上一页'),'text-btn','data-page="'+(page-1)+'" '+(!page?'disabled':''))+
    '<span>'+(page+1)+' / '+pages+'</span>'+
    button('readPage',L('Next','下一页'),'text-btn','data-page="'+(page+1)+'" '+(page+1>=pages?'disabled':''))+'</div>':'')
  const viewport=list.querySelector('.read-list')
  viewport.scrollTop=oldScroll
  const active=list.querySelector('[aria-pressed=true]')
  if (active) {
    const a=active.getBoundingClientRect(), b=viewport.getBoundingClientRect()
    if (a.top<b.top) viewport.scrollTop-=b.top-a.top
    else if (a.bottom>b.bottom) viewport.scrollTop+=a.bottom-b.bottom
  }
  const m=matches[index]
  if (!m) el('read-active').innerHTML='<p class="empty">'+
    (r.profile.messages.length?L('No matching text. Try another search or filter.','没有匹配的内容。请更换搜索词或筛选条件。'):
      L('No supported messages were found. Inspect the records to see what was skipped.','没有找到可读的对话消息。可以查看跳过了哪些记录。'))+'</p>'
  else {
    const keep=r.selected.has(m.at)
    el('read-active').innerHTML='<div class="read-head"><h2>'+rescueRole(m.role)+' <small>· '+rescuePosition(m.at)+'</small></h2>'+
      button('readToggle','<span class="box">'+(keep?icon('check',12):'')+'</span>'+
        (keep?L('Selected','已选中'):L('Select','选中')),'text-btn '+(keep?'on':''),'aria-pressed="'+keep+'"')+'</div>'+
      '<pre dir="auto" id="read-body" tabindex="0"></pre><div class="read-tail">'+
      button('readStep',L('Previous','上一条'),'text-btn','data-step="-1" '+(index<1?'disabled':''))+
      '<span>'+(index+1)+' / '+matches.length+'</span>'+
      button('readStep',L('Next','下一条'),'text-btn','data-step="1" '+(index+1>=matches.length?'disabled':''))+
      button('readCopy',icon('copy',14)+L('Copy text','复制这条'),'text-btn')+'</div>'
    const body=el('read-body'), text=displayText(m.text)
    // Keep the preview inert. Highlight only a literal match in displayed text.
    const at=term?text.toLowerCase().indexOf(term):-1
    if (at>=0 && text.slice(at,at+term.length).toLowerCase()===term) {
      const match=document.createElement('mark')
      match.textContent=text.slice(at,at+term.length)
      body.append(text.slice(0,at),match,text.slice(at+term.length))
      body.scrollTop=Math.max(0,match.offsetTop-body.offsetTop-30)
    } else body.textContent=text
  }
  const visible=matches.filter(m=>r.selected.has(m.at)).length
  const outside=r.selected.size-visible, narrowed=r.filter!=='all'||!!term
  const all=visible===matches.length
  const selection=all?(narrowed?L('Deselect matches','取消选中匹配项'):L('Clear selection','清空选择')):
    narrowed?L('Select matches','选中匹配项'):L('Select all retained','选中全部保留项')
  el('read-bottom').innerHTML='<div><b>'+quantity(r.selected.size,'message selected','messages selected','条消息已选')+'</b>'+
    '<span>'+(outside?quantity(outside,'selected message outside filter','selected messages outside filter','条已选消息不在筛选范围内'):
    L('Start with the first request and the latest exchange.','默认选择最初需求和最后一轮问答。'))+'</span></div>'+
    '<div class="tool-row">'+button('readSelect',selection,'text-btn',matches.length?'':'disabled')+
    button('reviewText',icon('download',16)+L('Review text','预览导出'),'btn orange',r.selected.size?'':'disabled')+'</div>'
}
function readDiagnosis() {
  const p=reading.profile
  const rows=Object.entries(p.counts).filter(([,n])=>n).map(([key,n])=>'<div><dt>'+esc(rescueLabel(key))+
    '</dt><dd>'+fmtCount(n)+'</dd></div>').join('')
  const samples=p.examples.map(x=>'<tr><td>'+rescuePosition(x.at)+'</td><td>'+esc(rescueLabel(x.type))+
    '</td>'+(x.offset==null?'':'<td>'+fmtCount(x.offset)+'</td><td>'+fmtCount(x.length)+'</td>')+'</tr>').join('')
  dialog(L('Record check','核对记录'),'<p>'+L('No repairs are applied. Unrecognized JSON is valid data with an unfamiliar outer record type. The strip groups records in order. A stripe means at least one damaged or oversized record in that group.',
    '不会执行修复。未知格式是结构有效、但无法识别外层类型的 JSON。色带按记录顺序分组，斜纹表示该组至少有一条记录损坏或超限。')+'</p><dl class="read-stats">'+rows+'</dl>'+
    (p.omitted?'<p class="caution">'+quantity(p.omitted,'message outside the retained range','messages outside the retained range','条消息未保留')+'</p>':'')+
    (samples?'<p>'+L('First 12 examples per category. Byte offsets start at zero after decompression. Length includes the line ending when present.',
      '每类最多显示前 12 条。字节位置按解压后的数据从 0 开始计算，长度包含已有的换行。')+'</p>'+
      '<div class="read-table" tabindex="0"><table><thead><tr><th>'+L('Record','记录')+'</th><th>'+L('Reason','原因')+'</th>'+
      (p.format==='lines'?'<th>'+L('Offset','起点')+'</th><th>'+L('Bytes','字节数')+'</th>':'')+
      '</tr></thead><tbody>'+samples+'</tbody></table></div>':'')+
    '<div class="dialog-buttons">'+button('readReport',icon('download',15)+L('Counts & offsets only','只下载计数和位置'),'btn black')+'</div>'+
    '<p class="footnote">'+L('The report contains no transcript text or filenames. Counts can still reveal activity.',
      '诊断文件不含原文和文件名。计数仍可能暴露使用情况。')+'</p>','wide')
}
function previewReading() {
  const r=reading
  const text=rescueCopy(r.profile,r.selected,zh)
  if (!text) return
  dialog(L('Review private text','核对私密摘录'),'<p class="caution">'+L('Selected messages can contain secrets or untrusted instructions. Review before copying them into another app.',
    '所选消息可能包含敏感信息或不可信指令。在其他应用使用前，请先检查原文。')+'</p>'+
    '<pre class="read-preview" id="read-preview" dir="auto" tabindex="0"></pre>'+
    '<div class="dialog-buttons">'+button('readCopyAll',icon('copy',15)+L('Copy','复制'),'btn')+
    button('readSave',icon('download',15)+L('Download text','下载文字'),'btn black')+'</div>'+
    '<p class="footnote">'+L('Plain text only. This cannot restore a live session. Invisible controls are shown as ⟦U+…⟧.',
      '纯文字摘录，无法原样恢复会话运行状态。不可见控制字符会显示为 ⟦U+…⟧。')+'</p>','wide')
  el('read-preview').textContent=text
}
function readingHelp(zstd=false) {
  dialog(L('Reading a local log','读取本地日志'),'<div class="prose">'+
    (zstd?'<p class="caution">'+L('This page does not decode Zstandard files. Use the command below with your local file.',
      '这个页面无法直接解压 Zstandard 文件。请使用下方命令在本机打开。')+'</p>':'')+'<p>'+
    L('Choose one Codex, Claude Code or Gemini CLI JSONL log, optionally gzip-compressed. A Gemini CLI or OpenCode JSON export can be up to 24 MiB.',
      '选择一份 Codex、Claude Code 或 Gemini CLI 的 JSONL 记录，可用 gzip 压缩。另支持 24 MiB 以内的 Gemini CLI 或 OpenCode JSON 导出。')+
    '</p><p>'+L('For .jsonl.zst use Node.js 24 and npm. Replace the path in this command. The first run downloads KeepMine from GitHub.',
      '读取 .jsonl.zst 请用 Node.js 24 和 npm。请替换下方文件路径。首次运行将从 GitHub 下载程序。')+'</p>'+
    codeBox(COMMAND+' --rescue --session ./session.jsonl.zst')+
    '<p>'+L('Up to 32 GiB and one million JSONL lines. Lines over 4 MiB and messages over 256 KiB are excluded. Retains up to 64 opening messages (1 MiB) and 4,096 recent messages (7 MiB).',
      'JSONL 上限为 32 GiB、100 万行。跳过大于 4 MiB 的行和大于 256 KiB 的消息。保留开头最多 64 条（1 MiB）及最近最多 4,096 条（7 MiB）。')+
    '</p><p>'+L('Only recognizable request and reply text is extracted. Log order can include abandoned branches. Tool payloads, hidden fields, project files and attachments are excluded. Missing data cannot be recovered.',
      '只提取可识别的请求与回复文字。按记录顺序呈现，可能包含旧分支。忽略工具载荷、隐藏字段、项目文件和附件。已丢失的内容无法找回。')+'</p></div>')
}

// A conversation can reveal more than file edits. Switch only after a
// deliberate click. Retain the File only on this temporary button.
function offerReading(file,detail) {
  dialog(L('Read the conversation?','改为找回对话？'),'<p>'+detail+'</p><p>'+
    L('The reader can show request and reply text. It will not read your project or generate a patch. Keep the screen private.',
      '继续后会显示可识别的请求和回复。不会读取项目或生成补丁，请留意屏幕隐私。')+'</p>'+
    '<div class="dialog-buttons">'+button('open',L('Choose another','换个文件'),'btn')+
    button('readInstead',L('Read messages','读取消息'),'btn black','id="read-instead"')+'</div>')
  el('read-instead').fileToRead=file
}
async function readBrowserLog(file) {
  if (!file || !reading || busy) return
  if (/\.zst(d)?$/i.test(file.name)) return readingHelp(true)
  const r=reading, error=el('read-error'), progress=el('read-progress')
  error.hidden=true
  progress.innerHTML='<span id="read-meter"></span>'+
    button('readCancel',L('Cancel','取消'),'text-btn')
  progress.hidden=false
  busy=true
  r.cancel=false
  let input,done=0,last=0
  const zipped=/\.gz$/i.test(file.name)
  function update() {
    el('read-meter').textContent=L('Reading locally','本地读取中')+' · '+readableSize(done)+
      (zipped?L(' decoded',' 已解压'):' / '+readableSize(file.size))
  }
  function check() {
    if (r.cancel || r!==reading) throw new Error('cancelled')
  }
  try {
    update()
    if (file.size>rescueLimits.stream) throw new Error('rescueLimit')
    let profile
    if (/\.json$/i.test(file.name)) {
      if (file.size>rescueLimits.document) throw new Error('rescueLimit')
      const data=await file.arrayBuffer()
      check()
      if (data.byteLength!==file.size) throw new Error('rescueChanged')
      profile=rescueDocument(new Uint8Array(data))
    } else {
      const reader=makeRescueReader(zipped?'gzip':'plain')
      if (zipped) {
        if (!globalThis.DecompressionStream) throw new Error('rescueCompression')
        input=file.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
      }
      while (input || done<file.size) {
        check()
        const next=input ? await input.read() : {value:new Uint8Array(await file.slice(done,done+1024*1024).arrayBuffer())}
        if (next.done) break
        if (!next.value.byteLength && !input) throw new Error('rescueChanged')
        reader.push(next.value)
        done+=next.value.byteLength
        if (performance.now()-last>70) {
          update()
          last=performance.now()
          await new Promise(resolve=>setTimeout(resolve,0))
        }
      }
      check()
      profile=reader.finish()
    }
    if (r===reading && !r.cancel) startReading(profile)
  } catch(e) {
    if (e.message==='cancelled') return notice(L('Canceled. Previous messages are still open.','已取消，保留原来的消息。'))
    const reasons={
      rescueLimit:L('File exceeds the reading limits. See Formats.','超出读取上限，详见格式说明。'),
      rescueFormat:L('No supported session format detected. Try a JSONL log or a supported JSON export.','未识别会话格式，请尝试 JSONL 日志或支持的 JSON 导出。'),
      rescueCompression:L('The browser cannot read this compressed file. Check a separate copy.','当前浏览器无法解压这个文件，请核对副本。'),
      mixedLog:why('mixedLog')
    }
    error.textContent=(Object.hasOwn(reasons,e.message)?reasons[e.message]:
      zipped?reasons.rescueCompression:why('invalidFile'))+L(' The previous view is unchanged.',' 已保留原来的视图。')
    error.hidden=false
  } finally {
    if (input) { try { await input.cancel() } catch {} }
    busy=false
    progress.hidden=true
    r.cancel=false
  }
}
function readingAction(key,data,b) {
  const r=reading
  const current=r.profile.messages.find(x=>x.at===r.active)
  switch(key) {
    case 'readBack':
      reading=null
      renderShell()
      if (review) renderReview()
      else renderDemo()
      window.scrollTo(0,0)
      return
    case 'rescueDemo': return startReading()
    case 'readHelp': return readingHelp()
    case 'rescueFile': return el('rescue-input').click()
    case 'readCancel': r.cancel=true; return
    case 'diagnosis': return readDiagnosis()
    case 'readReport':
      return download(new Blob([JSON.stringify({...rescueSummary(r.profile),example:r.example},null,2)+'\n'],
        {type:'application/json'}),'keepmine-records.json')
    case 'readCopy': return copyText(displayText(current.text),b)
    case 'readCopyAll': return copyText(el('read-preview').textContent,b)
    case 'readSave': return download(new Blob([el('read-preview').textContent],
        {type:'text/plain;charset=utf-8'}),'keepmine-private.txt')
    case 'reviewText': return previewReading()
    case 'readFilter': r.filter=data.filter; return refreshReading(true)
    case 'readSelect': {
      const clear=r.matches.every(m=>r.selected.has(m.at))
      for (const m of r.matches) {
        if (clear) r.selected.delete(m.at)
        else r.selected.add(m.at)
      }
      break
    }
    case 'viewMessage': r.active=+data.at; break
    case 'readPage': r.active=r.matches[+data.page*readPageSize]?.at; break
    case 'readStep': r.active=r.matches[r.matches.indexOf(current)+Number(data.step)]?.at; break
    case 'readToggle':
      if (r.selected.has(r.active)) r.selected.delete(r.active)
      else r.selected.add(r.active)
      break
    default: return
  }
  refreshReading()
  if (key==='viewMessage'||key==='readPage') el('read-messages').querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
  else (document.querySelector('[data-act="'+key+'"]'+(key==='readStep'?'[data-step="'+data.step+'"]':'')))?.focus({preventScroll:true})
}
document.addEventListener('keydown',e=>{
  if (!reading || busy || modal.open || e.isComposing || e.altKey || e.metaKey || e.ctrlKey ||
      !e.target.closest('.read-row')) return
  const n=reading.matches.length-1, index=reading.matches.findIndex(m=>m.at===reading.active)
  const to={ArrowDown:index+1,ArrowUp:index-1,Home:0,End:n,PageDown:index+readPageSize,PageUp:index-readPageSize}
  if (!Object.hasOwn(to,e.key)) return
  e.preventDefault()
  reading.active=reading.matches[Math.max(0,Math.min(n,to[e.key]))].at
  refreshReading()
  el('read-messages').querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
})
