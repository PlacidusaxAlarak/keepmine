// Filtering changes navigation only. Selection always uses the original
// per-file action IDs, independent of the sort order and visible rows.
function fileEntries(r) {
  const query=searchKey(r.filter || '').trim()
  const visible=[]
  let hiddenChanges=0
  for(const [index,file] of r.plan.files.entries()) {
    const held=file.actions.some(a=>a.reason && a.reason!=='already')
    if (!query || searchKey(file.path).includes(query)) visible.push({file,index,held})
    else if (file.patch) hiddenChanges++
  }
  if (r.sort==='path') visible.sort((a,b)=>a.file.path.localeCompare(b.file.path))
  if (r.sort==='held') visible.sort((a,b)=>Number(b.held)-Number(a.held))
  if (r.sort==='size') visible.sort((a,b)=>b.file.added+b.file.removed-a.file.added-a.file.removed)
  return {visible,hiddenChanges}
}
function fileButtons(r) {
  const {visible,hiddenChanges}=fileEntries(r)
  const next=visible.find(entry=>!r.seen.has(entry.file.path))
  const rows=visible.map(({file,index,held})=>{
    const stats=!file.patch?'':'<span class="line-counts" title="'+L('Lines in the proposed patch','建议补丁行数')+
      '"><span>+'+file.added+'</span><span>−'+file.removed+'</span></span>'
    const state=held?L('Has held changes','有保留项'):file.patch?L('In patch','补丁中'):L('Unchanged','无变动')
    const seen=r.seen.has(file.path)
    return button('file','<span class="state-dot '+(held?'waiting':file.patch?'ready':'')+'"></span>'+
      '<bdi>'+esc(file.path)+'</bdi>'+(seen?icon('eye',13):'')+stats+
      '<span class="sr-only"> · '+state+(seen?L(' · viewed',' · 已查看'):'')+'</span>',
      'row-file '+(index===r.file?'chosen-file':''),'data-n="'+index+'" aria-pressed="'+(index===r.file)+'"')
  }).join('')
  const note=!r.filter?'':'<p class="filtered" role="status">'+visible.length+' / '+r.plan.files.length+
    (hiddenChanges?' · '+quantity(hiddenChanges,'selected file hidden','selected files hidden','个选中文件被隐藏'):'')+'</p>'
  return note+'<div class="file-rows">'+(rows||'<p class="file-none">'+L('No matching files','没有匹配的文件')+'</p>')+'</div>'+
    (r.plan.files.length>1?'<div class="file-extra">'+
      button('nextFile',L('Next unviewed','下一份未查看')+icon('arrow',13),'text-btn',
        next?'data-n="'+next.index+'"':'disabled')+
      (r.skip.size?button('allFiles',L('Select available','全选可撤回项'),'text-btn'):'')+'</div>':'')
}
function fileList(r) {
  const n=r.plan.files.length
  const label=L('Filter paths','筛选路径')
  const choices=[['record',L('Log order','记录顺序')],['size',L('Largest patch','改动行数')],
    ['held',L('Held first','保留项优先')],['path',L('Path A–Z','路径排序')]]
  const controls=n>3?'<div class="file-controls"><div>'+icon('search',14)+
    '<input id="file-filter" type="search" maxlength="160" autocomplete="off" spellcheck="false" value="'+esc(r.filter)+
    '" placeholder="'+label+'" aria-label="'+label+'"></div>'+
    '<select id="file-sort" aria-label="'+L('Sort files','文件排序')+'">'+choices.map(([id,title])=>
      '<option value="'+id+'" '+(r.sort===id?'selected':'')+'>'+title+'</option>').join('')+'</select></div>':''
  return '<aside class="file-list"><div class="file-list-head">'+L('Files','文件')+'<span>'+
    r.seen.size+'/'+n+L(' viewed',' 已查看')+'</span></div>'+controls+
    '<div id="file-buttons">'+fileButtons(r)+'</div></aside>'
}

document.addEventListener('input',event=>{
  if(event.target.id!=='file-filter' || !review) return
  review.filter=event.target.value
  el('file-buttons').innerHTML=fileButtons(review)
})
document.addEventListener('change',event=>{
  if(event.target.id!=='file-sort' || !review) return
  review.sort=event.target.value
  el('file-buttons').innerHTML=fileButtons(review)
})
