// A single session can be searched offline. --recent also supplies a
// bounded set of other sessions whose recorded roots matched this project.
function findDialog(path = '') {
  const r = review
  if (!r) return
  const local = r.catalog.length
  const hint = L('Search request excerpts, file paths, tools or dates','搜索需求片段、文件路径、工具或日期')
  const notes = []
  if (r.recent) {
    if (r.recent.limited) notes.push(L('Large or older sessions may be missing.','较大或较早的会话可能未列出。'))
    if (r.recent.skipped) notes.push(quantity(r.recent.skipped,'log skipped','logs skipped','份日志已跳过'))
  }
  dialog(path?L('File history','文件历史'):L('Find a turn','查找改动轮次'),
    (path?'<p class="history-path"><bdi>'+esc(path)+'</bdi></p>':'')+
    '<div class="find-field">' + icon('search',18) + '<input id="query" type="search" maxlength="200" ' +
    aria(hint) + ' placeholder="' + hint + '" autocomplete="off" autocapitalize="none" spellcheck="false"></div>' +
    '<div class="find-summary"><span id="find-count" role="status"></span><span>' +
    quantity(local,'session','sessions','份会话') + ' · ' + L('Local time','本地时间') + '</span></div>' +
    '<div class="find-results" id="matches"></div>' +
    (notes.length ? '<div class="warnings">' + esc(notes.join(' ')) + '</div>' : '') +
    '<div class="find-tip">' + icon('lock',14) +
    (path?L('Only loaded records appear. Later-write checks use the selected session only.',
      '仅显示已载入的记录。判断后续写入时只使用选中会话中的记录。'):
    L('Local search uses the first 100 characters of a request and its file paths.',
      '仅在本机检索，使用需求开头的 100 个字符和文件路径。')) + '</div>', 'finder')
  el('query').exactPath = path
  el('query').addEventListener('input',showMatches)
  showMatches()
  el('query').focus()
}

function showMatches() {
  const r = review
  const exact = el('query').exactPath
  const rows = exact ? r.rows.filter(row=>row.paths.includes(exact)) : r.rows
  const {results, count} = findTurns(rows, el('query').value)
  const countText = quantity(count,'turn','turns','轮改动')
  el('find-count').textContent = count > results.length ?
    L('Showing '+results.length+' of '+count+' · refine to see more',
      '共 '+count+' 轮，显示前 '+results.length+' 轮，请缩小范围') : countText
  const box = el('matches')
  box.innerHTML = results.map(({group,index,paths,time,file}) => {
    const s = r.catalog[group], t = s.turns[index]
    const current = r.session===s && r.index===index
    if (exact) file=paths.indexOf(exact)
    const later = exact && s===r.session && r.plan.files[r.file].laterTurns?.includes(t.number)
    const label = s.source + (r.catalog.length>1 ? ' · '+L('Session ','会话 ')+(group+1) : '') +
      ' · '+L('Turn '+t.number,'第 '+t.number+' 轮') +
      (later?L(' · later write',' · 后续写入'):current&&exact?L(' · selected',' · 当前选择'):'')
    const title = t.title || quantity(paths.length,'edited file','edited files','个文件有改动')
    return button('pick','<span class="match-meta"><span>' + esc(label) + '</span><span>' + esc(time) +
      '</span></span><strong dir="auto">' + esc(title) + '</strong>' +
      '<span class="match-path">'+icon('file',13)+'<bdi>' + esc(paths[file]) + '</bdi>' +
      (paths.length > 1 ? '<small>+'+(paths.length-1)+'</small>' : '')+'</span>', 'match',
      'data-group="'+group+'" data-i="'+index+'" data-file="'+file+'"'+(current?' aria-current="true"':''))
  }).join('') || '<p class="empty">' +
    L('No matching turn. Try one word from the request or a shorter path.',
      '没有匹配的改动。试试需求中的一个词，或更短的文件名。') + '</p>'
  box.scrollTop=0
}

function updateReadable(r,unreadable) {
  r.unreadable = unreadable
  for (const draft of r.drafts.values()) draft.seen.clear()
  for (const s of r.catalog) {
    const paths=new Set(s.turns.flatMap(t=>t.edits.map(e=>e.path)))
    const count=[...unreadable].filter(name=>paths.has(name)).length
    if (count) s.warnings.fileRead=count
    else delete s.warnings.fileRead
  }
}

function chooseTurn(group,index,file=0) {
  const r = review, previous = r.session.turns[r.index]
  const s = r.catalog[group], next = s?.turns[index]
  if (!next) return
  if (modal.open) modal.close()
  if (next !== previous) {
    r.drafts.set(previous,{skip:r.skip,seen:r.seen})
    const draft=r.drafts.get(next)
    r.session=s; r.index=index; r.skip=draft?.skip || new Set()
    r.seen=draft?.seen || new Set()
    r.remove.clear()
  }
  r.filter=''; r.file=file; r.tab='blocks'; r.limit=80
  renderReview()
  el('turns').focus({preventScroll:true})
  document.querySelector('.row-file.chosen-file')?.scrollIntoView({block:'nearest'})
}

document.addEventListener('keydown',event=>{
  if (!review || meter || reading || busy || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
  if (!modal.open) {
    if (event.key==='/' && !event.target.closest('input,textarea,select,[contenteditable]')) {
      event.preventDefault()
      findDialog()
    }
    return
  }
  if (!el('query')) return
  const query=el('query'), hit=event.target.closest('button[data-act="pick"]')
  const first=el('matches').querySelector('button')
  if (!hit && event.target!==query) return
  if (event.key==='Enter' && !hit && first) {
    event.preventDefault()
    first.click()
  } else if (event.key==='ArrowDown' && first) {
    event.preventDefault()
    const next=hit?hit.nextElementSibling:first
    next?.focus()
  } else if (event.key==='ArrowUp' && hit) {
    event.preventDefault()
    const previous=hit.previousElementSibling || query
    previous.focus()
  }
})
