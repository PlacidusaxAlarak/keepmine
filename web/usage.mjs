// Optional, read-only meter for a log the user chose. The shared parser
// returns a bounded numeric profile and never passes message text to this view.
let meter=null
const meterPage=10
const fmtCount=n=>n==null?'—':n.toLocaleString('en-US',{maximumFractionDigits:2})
const pctCount=n=>n==null?'—':fmtCount(n)+'%'
function runName(i) { return L('Run ','记录 ')+(i===0?'A':'B') }
function meterMethod(profile,n) {
  if (profile.method==='intervals') return quantity(n,'interval','intervals','个观测区间')
  if (profile.method==='messages') return quantity(n,'message','messages','条助手消息')
  return quantity(n,'response','responses','次响应')
}
function categoryName(kind) {
  return {read:L('File reads','文件读取'),edit:L('Edits','文件编辑'),shell:L('Shell','终端'),
    web:L('Web','网页'),other:L('Other','其他')}[kind] || L('Other','其他')
}
function profilePeak(profile) {
  const field=profile.summary.other===null?'input':'other'
  return {index:peakObservation(profile.rows,field),field}
}
function chooseProfile(active) {
  const peak=profilePeak(meter.profiles[active])
  meter.active=active
  meter.selected=Math.max(0,peak.index)
  meter.page=Math.floor(meter.selected/meterPage)
}
function showUsage(profiles,example=false) {
  if (!profiles) {
    profiles=[parseUsage(exampleUsageLog()),parseUsage(exampleUsageLog(true))]
    example=true
  }
  meter={profiles,example}
  chooseProfile(0)
  stopMotion()
  if (modal.open) modal.close()
  renderShell()
  renderUsage()
  window.scrollTo(0,0)
}
function meterNotes(profile) {
  const labels={
    copies:L('Repeated records counted once','重复记录只计一次'),
    conflicts:L('Inconsistent Codex response IDs dropped','同一响应 ID 的计数矛盾，已排除'),
    updates:L('Updated Claude message counters counted at last complete reading','同一条 Claude 消息使用最后一次完整计数'),
    reset:L('Counter decreased. Only growth past the previous reading is counted. Some usage may be missing.','累计计数回退，仅计超出上一次有效读数的增量，可能漏计。'),
    earlierSnapshots:L('Earlier snapshots excluded in favor of individual responses','已有逐次响应记录，排除早期快照'),
    partial:L('Earlier history unavailable. Started with the last reported interval','开头缺少更早记录，从首个可核对的区间起算'),
    roots:L('Workspace paths changed inside this log','日志中工作目录发生变化'),
    nonText:L('Results without supported text skipped','已跳过没有受支持文本的工具结果'),
    invalid:L('Incomplete or inconsistent counters skipped','跳过不完整或矛盾的计数'),
    broken:why('broken'),large:why('large')
  }
  const entries=Object.entries(profile.notes)
  if (!entries.length) return ''
  const incomplete=entries.some(([k])=>!['copies','updates'].includes(k))
  return '<details class="warnings meter-warnings"><summary>'+icon('warn',15)+
    (incomplete?L('Partial coverage · check exclusions','覆盖不完整，请检查排除项'):L('Duplicate records handled','已处理重复记录'))+
    '</summary><ul>'+entries.map(([k,v])=>'<li>'+v+' × '+esc(labels[k]||why(k))+'</li>').join('')+'</ul></details>'
}

function measureTable(items,headers,cls='') {
  return '<div class="usage-table '+cls+'"><table><thead><tr>'+
    headers.map(x=>'<th scope="col">'+x+'</th>').join('')+'</tr></thead><tbody>'+
    items.map(row=>'<tr>'+row.map((v,i)=>i?'<td>'+v+'</td>':'<th scope="row">'+v+'</th>').join('')+'</tr>').join('')+
    '</tbody></table></div>'
}
function compareTable(profiles) {
  const keys=[
    [L('Observations','观测数'),'observations'],
    [L('Median input','输入中位数'),'medianInput'],
    [L('Median input excluding cache reads','扣除缓存读取后的输入中位数'),'medianOther'],
    [L('Median output','输出中位数'),'medianOutput'],
    [L('Input across observations','累计输入'),'input'],
    [L('Read from cache','缓存读取'),'read'],
    [L('Cache read share of input','缓存读取占全部输入'),'cacheReadPercent',pctCount],
    [L('Written to cache','缓存写入'),'write'],
    [L('Output','累计输出'),'output'],
    [L('Including reasoning','其中推理'),'reasoning'],
    [L('Input + output','输入与输出合计'),'total'],
    [L('Recorded text results','工具返回文本条数'),'toolResults'],
    [L('Median result size (bytes)','工具结果中位数（字节）'),'medianToolBytes'],
    [L('Recorded result size (bytes)','工具结果总大小（字节）'),'toolBytes']
  ]
  const items=keys.map(([label,key,format=fmtCount])=>[label,...profiles.map(p=>format(p.summary[key]))])
  const split=profiles.length===2
  const summary=L('Logged tokens','日志记录的 Token')
  return '<section class="meter-breakdown"><h2>'+(split?L('Compare two runs','对比两次运行'):L('All observations','全部观测'))+
    '</h2><p>'+L('Counts are tokens unless marked. A dash means unavailable. Each input may repeat prior context.',
    '除注明外，数量单位为 Token。横线表示缺少数据。每次输入可能重复包含先前的上下文。')+'</p>'+
    (split && profiles[0].method!==profiles[1].method?'<p class="caution">'+
      L('These logs count different units. Per-observation values may be incomparable.',
        '两份日志的观测单位不同，每条记录的数值可能无法直接比较。')+'</p>':'')+
    measureTable(items,[summary,...profiles.map((p,i)=>runName(i)+'<small>'+esc(p.versions.join(' / '))+'</small>')])+
    (split?'<p class="footnote">'+L('Compare the same task under similar conditions. Two logs cannot isolate a cause.',
      '建议选用相同任务、条件相近的两次运行。仅凭两份记录无法确定成因。')+'</p>':'')+'</section>'
}

function focusedMeter(profile) {
  const i=meter.selected, row=profile.rows[i], prior=profile.rows[i-1]
  if (!row) return ''
  const entries=[
    [L('Total input','全部输入'),row.input],[L('Read from cache','缓存读取'),row.read],
    [L('Input excluding reads','扣除缓存读取的输入'),row.other],
    [L('Of that, cache writes','其中缓存写入'),row.write],[L('Output','输出'),row.output],
    [L('Of that, reasoning','其中推理'),row.reasoning]
  ]
  const start=prior?.line || 0
  const preceding=profile.tools.filter(t=>t.line>start && t.line<row.line)
  const big=preceding.reduce((p,t)=>!p || t.bytes>p.bytes?t:p,null)
  const relative=row.other!=null && prior?.other!=null ? row.other-prior.other : null
  const note=relative===null ? '' : '<div class="meter-delta">'+
    L('Input excluding reads vs previous','扣除缓存读取后，相比上一条')+
    '<strong>'+(relative>0?'+':'')+fmtCount(relative)+'</strong></div>'
  return '<aside class="meter-side" id="meter-details" aria-live="polite" aria-atomic="true">'+
    '<div class="meter-side-head"><strong>'+L('Observation #','第 ')+(i+1)+L('',' 条观测')+'</strong><span>'+
      L('Log line ','日志行 ')+row.line+(row.lastLine?' / '+row.lastLine:'')+'</span></div>'+
    '<dl>'+entries.map(([name,n])=>'<div><dt>'+name+'</dt><dd>'+fmtCount(n)+'</dd></div>').join('')+'</dl>'+note+
    '<div class="meter-event"><b>'+L('Preceding tool results','此前的工具结果')+'</b>'+
    (big?'<p>'+quantity(row.beforeResults,'text result','text results','条文本结果')+' · '+fmtCount(row.beforeBytes)+
      L(' bytes',' 字节')+'</p><p>'+L('Largest','最大一条')+' · '+categoryName(big.kind)+' · '+fmtCount(big.bytes)+
      L(' bytes · line ',' 字节 · 行 ')+big.line+'</p><small>'+
      L('Ordered by log line. This cannot show how many tokens a result caused.',
        '按日志行排序，无法由此推断工具结果实际带来了多少 Token。')+'</small>':
      '<p>'+L('No text result recorded here.','此区间没有记录工具返回文本。')+'</p>')+'</div></aside>'
}

function usageChart(profile) {
  const rows=profile.rows
  if (!rows.length) return '<p class="warnings">'+
    L('No complete token counters. Only tool result sizes are available.','没有完整 Token 计数，仅显示工具结果大小。')+'</p>'
  const {index,field}=profilePeak(profile)
  const high=rows[index]
  const value=fmtCount(high[field])
  const title=field==='input'?L('Peak input','输入峰值'):L('Peak input excluding cache reads','扣除缓存读取后的输入峰值')
  const max=meter.profiles.reduce((m,p)=>p.rows.reduce((n,r)=>Math.max(r.input,n),m),0)
  const percent=n=>max?100*n/max:0
  const paged=rows.length>meterPage
  const offset=meter.page*meterPage
  const shown=rows.slice(offset,offset+meterPage)
  const barRows=shown.map((r,j)=>{
    const k=offset+j
    const read=r.read
    const layer=read===null ? '<i class="unknown" style="width:'+percent(r.input)+'%"></i>' :
      '<i class="uncached" style="width:'+percent(r.other)+'%"></i>'+
      '<i class="cached" style="width:'+percent(read)+'%"></i>'
    const text=L('Log line ','日志行 ')+r.line+' · '+L('Read from cache ','缓存读取 ')+fmtCount(read)+
      ' · '+L('Output ','输出 ')+fmtCount(r.output)
    return button('observation','<span class="meter-number">'+String(k+1).padStart(2,'0')+'</span>'+
      '<span class="meter-track" aria-hidden="true">'+layer+'</span><span>'+fmtCount(r.other)+'</span><strong>'+
      fmtCount(r.input)+'</strong><span class="sr-only">'+text+'</span>', 'meter-row',
      'data-n="'+k+'" aria-controls="meter-details" aria-pressed="'+(meter.selected===k)+'"')
  }).join('')
  return '<section class="usage-chart"><div class="usage-chart-head"><div><div class="eyebrow">'+title+'</div>'+
    '<h2>'+value+'<small> '+L('tokens','Token')+' · #'+(index+1)+'</small></h2></div>'+
    button('peak',icon('arrow',15)+L('Show peak','查看峰值'),'btn')+'</div>'+
    '<div class="meter-key"><span><i class="uncached"></i>'+L('Input excluding reads','扣除缓存读取')+
    '</span><span><i class="cached"></i>'+L('Read from cache','缓存读取')+'</span>'+
    (profile.summary.read===null?'<span><i class="unknown"></i>'+L('Cache unknown','缓存未知')+'</span>':'')+
    '<span>'+L('Scale 0–','量程 0–')+fmtCount(max)+'</span></div>'+
    '<div class="meter-layout"><div class="meter-graph">'+
    '<div class="meter-columns"><span>#</span><span>'+L('Input tokens','输入 Token')+'</span>'+
    '<span>'+L('Excl. reads','扣除读取')+'</span><span>'+L('Total','总输入')+'</span></div>'+barRows+
    (paged?'<div class="meter-pages">'+
      button('meterPrev',L('Previous','上一页'),'text-btn',offset===0?'disabled':'')+
      '<span>'+(offset+1)+'–'+(offset+shown.length)+' / '+rows.length+'</span>'+
      button('meterNext',L('Next','下一页'),'text-btn',offset+shown.length===rows.length?'disabled':'')+'</div>':'')+
    '</div>'+focusedMeter(profile)+'</div></section>'
}

function resultTable(profile) {
  const groups=profile.summary.byTool
  if (!groups.length) return ''
  const headers=[L('Tool','工具'),L('Results','结果数'),L('Bytes','字节'),L('Largest','最大值'),L('Line','行号')]
  const items=groups.map(g=>[categoryName(g.kind),fmtCount(g.count),fmtCount(g.bytes),fmtCount(g.largest),g.line])
  return '<section class="meter-breakdown"><h2>'+L('Tool result sizes','工具返回大小')+' · '+runName(meter.active)+
    '</h2><p>'+L('UTF-8 bytes in recorded text, including any wrappers. Binary content and images are excluded.',
      '按返回文本在日志里的 UTF-8 字节数计算，含文字包装，不含二进制数据和图片。')+'</p>'+
    measureTable(items,headers,'tools')+'</section>'
}

function renderUsage() {
  const {profiles,example,active}=meter
  const profile=profiles[active], s=profile.summary
  const title=L('Where did the tokens go?', 'Token 都花在哪了？')
  document.title='KeepMine · '+title
  const windowNotes=profile.windows.map(w=>'<div class="meter-window"><strong>'+
    L('Usage snapshot','额度快照')+' · '+w.minutes+L(' min window',' 分钟窗口')+' · '+pctCount(w.percent)+
    '</strong> '+L('used at log line ','已用，日志行 ')+w.line+' · '+
    L('Historical reading only.','仅代表当时的记录。')+'</div>').join('')
  const actions=button('usageFile',icon('open')+L('Open log','打开日志'),'btn black')+
    (example?'':button('usageCompare',icon('compare')+L('Compare log','对比日志'),'btn'))
  const switches=profiles.map((p,i)=>button('profile',runName(i),i===active?'active':'',
    'data-n="'+i+'" aria-pressed="'+(active===i)+'"')).join('')
  main.innerHTML='<section class="usage"><div class="desk-head"><div><div class="eyebrow">'+
    (example?L('Synthetic example · 2 runs','模拟示例 · 两次运行'):L('Local log inspection','本地日志分析'))+
    '</div><h1>'+title+'</h1></div><div class="tool-row">'+actions+'</div></div>'+
    '<p class="meter-description">'+
    L('Open one or two Codex or Claude Code JSONL logs. Only recorded counts and tool text sizes are analyzed. No project files are read.',
      '打开一份或两份 Codex 或 Claude Code JSONL 日志。仅分析记录的计数和工具文本大小，不读取项目文件。')+
    '</p><input type="file" hidden id="usage-input" accept=".jsonl,.txt" multiple>'+
    '<input type="file" hidden id="usage-comparison" accept=".jsonl,.txt">'+
    '<p id="meter-progress" role="status" hidden></p><p id="meter-error" role="alert" hidden></p>'+
    '<div class="meter-toolbar"><div class="meter-identity">'+
    (profiles.length>1?'<div class="segment">'+switches+'</div>':'')+
    '<span>'+esc(profile.source)+' · '+(s.observations?meterMethod(profile,s.observations):L('Tool results','工具返回'))+'</span></div>'+
    button('saveUsage',icon('download',15)+L('Export counts','导出计数'),'text-btn')+'</div>'+
    meterNotes(profile)+usageChart(profile)+
    '<div class="meter-caveat">'+icon('shield',16)+
    L('These are local records. Billing, live quota and model routing require service-side evidence.',
      '本页仅反映本地记录。扣费、实时余额和模型路由需要服务端证据。')+'</div>'+
    windowNotes+resultTable(profile)+compareTable(profiles)+
    '<details class="meter-details"><summary>'+L('How the counts work','如何计算')+'</summary><p>'+
    L('For Codex, individual response counters take priority over cumulative snapshots. For older logs, adjacent snapshots form intervals that may cover multiple responses. Cache reads are already included in input. For Claude Code, input is the sum of ordinary input, cache reads and writes. Repeated message IDs count once.',
      'Codex 优先使用逐次响应计数。旧日志使用相邻累计快照的差值，一个区间可能包含多次响应。输入已经包含缓存读取。Claude Code 将普通输入、缓存读取和写入相加，重复消息 ID 只计一次。')+
    '</p><p>'+L('Reasoning is part of output. Tool results appear in log order, so a large result before a spike is a lead to check. The app cannot see what reached the model.',
      '推理已计入输出。工具结果按日志行排列，峰值前出现较大的内容可以作为排查线索。工具无法知道模型实际收到什么。')+
    '</p></details><div class="under"><span>'+icon('lock',15)+
    L('Private by default. Keep exported counts in a trusted place.','仅在本机处理。请妥善保管导出的计数。')+'</span>'+
    (example?button('exampleLog',icon('download',14)+L('Get this sample JSONL','下载此示例日志'),'text-btn'):
      button('usageDemo',L('Clear and show example','清除记录并查看示例'),'text-btn'))+'</div></section>'
}

async function loadUsage(files,compare) {
  if (busy || !meter || !files.length) return
  busy=true
  const target=meter
  const progress=el('meter-progress'),error=el('meter-error')
  error.hidden=true
  try {
    if (files.length>(compare?1:2)) throw new Error('usageFiles')
    const profiles=compare?[meter.profiles[0]]:[]
    for (const file of files) {
      if (file.size>limits.jsonl) throw new Error('logLimit')
      const reader=makeUsageReader()
      const decoder=new TextDecoder('utf-8',{fatal:true})
      progress.hidden=false
      for (let at=0;at<file.size;at+=limits.chunk) {
        const bytes=await file.slice(at,at+limits.chunk).arrayBuffer()
        if (target!==meter) return
        reader.push(decoder.decode(bytes,{stream:true}))
        progress.textContent=runName(profiles.length)+' · '+L('Reading locally','本地读取')+' '+
          Math.round(100*(at+bytes.byteLength)/file.size)+'%'
      }
      reader.push(decoder.decode())
      const parsed=reader.finish()
      if (profiles.length && parsed.source!==profiles[0].source) throw new Error('usageMixed')
      profiles.push(parsed)
    }
    if (target===meter) showUsage(profiles,false)
  } catch(e) {
    error.hidden=false
    error.textContent=why(e.message)+' '+L('The previous view is unchanged.','原视图保持不变。')
  } finally { busy=false;progress.hidden=true }
}
function meterAction(key,data) {
  const r=meter, profile=r.profiles[r.active]
  switch (key) {
    case 'usageBack':
      meter=null
      renderShell()
      if (review) renderReview()
      else renderDemo()
      window.scrollTo(0,0)
      return
    case 'usageDemo': return showUsage()
    case 'usageFile': return el('usage-input').click()
    case 'usageCompare': return el('usage-comparison').click()
    case 'profile': chooseProfile(+data.n); break
    case 'peak': chooseProfile(r.active); break
    case 'observation': r.selected=+data.n; break
    case 'meterPrev': case 'meterNext': {
      r.page+=key==='meterNext'?1:-1
      r.selected=r.page*meterPage
      break
    }
    case 'exampleLog':
      if (r.example) download(exampleUsageLog(r.active===1),'usage-example-'+(r.active===1?'b':'a')+'.jsonl')
      return
    case 'saveUsage':
      return dialog(L('Export counts','导出计数'),'<p>'+
        L('The JSON contains recorded counts, client versions, tool categories and log line numbers. It excludes prompts, tool content, account percentages, session IDs, filenames and timestamps. The remaining numbers can still reveal activity.',
          'JSON 包含记录的计数、客户端版本、工具类别和日志行号。已排除需求文本、工具内容、额度百分比、会话 ID、文件名和时间戳。其余数字仍可能透露使用情况。')+
        '</p><div class="dialog-buttons">'+button('close',L('Cancel','取消'),'btn')+
        button('usageJSON',icon('download')+'usage.json','btn black')+'</div>')
    case 'usageJSON':
      return download(JSON.stringify(usageManifest(r.profiles,r.example),null,2)+'\n','usage.json')
    default: return
  }
  renderUsage()
  if (key==='peak') {
    document.querySelector('.meter-row[aria-pressed=true]')?.scrollIntoView({block:'center'})
  } else if (key==='observation' && matchMedia('(max-width:760px)').matches) {
    el('meter-details')?.scrollIntoView({block:'nearest'})
  }
}

document.addEventListener('keydown',event=>{
  if (!meter || busy || modal.open || event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return
  if (!event.target.closest('.meter-row')) return
  const max=meter.profiles[meter.active].rows.length-1
  const current=+event.target.closest('.meter-row').dataset.n
  const keys={ArrowDown:current+1,ArrowUp:current-1,PageDown:current+meterPage,PageUp:current-meterPage,Home:0,End:max}
  if (!Object.hasOwn(keys,event.key)) return
  event.preventDefault()
  meter.selected=Math.max(0,Math.min(max,keys[event.key]))
  meter.page=Math.floor(meter.selected/meterPage)
  renderUsage()
  document.querySelector('.meter-row[aria-pressed=true]')?.focus()
})
