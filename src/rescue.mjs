import { displayText } from './common.mjs'

// This mode makes a text reading copy only. Its data must never be used as
// evidence for an undo or sent to the usage inspector or an agent.
export const rescueLimits = Object.freeze({
  stream: 32 * 1024 ** 3, inputRow: 4 * 1024 ** 2, records: 1_000_000,
  document: 24 * 1024 ** 2, message: 256 * 1024,
  first: 64, last: 4096, firstBytes: 1024 ** 2, lastBytes: 7 * 1024 ** 2
})
const rescueEncoder = new TextEncoder()
const stringPart = x => typeof x==='string' ? x : ''

// Collect only fields used for conversational text. Never stringify objects,
// parse tool outputs or guess a missing user message from model inputs.
function contentText(value, kind) {
  if (typeof value==='string') return value
  if (!Array.isArray(value) || value.some(x=>x?.type==='tool_result'||x?.functionResponse)) return ''
  const valid = x => x && !x.synthetic && !x.ignored && !x.thought &&
    (x.type==='text' || kind==='codex' && x.type==='Text' || kind==='gemini' && !x.type)
  return value.filter(valid).map(x=>stringPart(x.text)).filter(Boolean).join('\n')
}

function rescueText(row, source, document) {
  if (!row || typeof row!=='object' || Array.isArray(row)) return null
  const request = text => ({role:'request',text})
  const reply = text => ({role:'reply',text})
  if (source==='Codex') {
    if (row.type!=='event_msg') return null
    const p=row.payload
    if (p?.type==='user_message') return request(stringPart(p.message))
    if (p?.type==='agent_message' && (!p.phase||p.phase==='final_answer')) return reply(stringPart(p.message))
    if (p?.type!=='item_completed') return null
    const item=p.item
    if (item?.type==='UserMessage') return request(contentText(item.content,'codex'))
    if (item?.type==='AgentMessage' && (!item.phase||item.phase==='final_answer'))
      return reply(contentText(item.content,'codex'))
  }
  if (source==='Claude Code') {
    if (row.isMeta || row.isSidechain || row.isCompactSummary || row.isApiErrorMessage || row.toolUseResult) return null
    const m=row.message
    if (row.type==='user' && m?.role==='user') return request(contentText(m.content,'claude'))
    if (row.type==='assistant' && m?.role==='assistant') return reply(contentText(m.content,'claude'))
  }
  if (source==='Gemini CLI') {
    if (row.type==='user') return request(contentText(row.content,'gemini'))
    if (row.type==='gemini') return reply(contentText(row.content,'gemini'))
  }
  if (source==='OpenCode' && document) {
    const type=row.info?.role || row.type || row.role
    if (type==='user') return request(stringPart(row.text)||contentText(row.parts || row.content,'opencode'))
    if (type==='assistant') return reply(contentText(row.parts || row.content,'opencode'))
  }
  return null
}

function rowClient(row) {
  if (!row || typeof row!=='object') return ''
  if (['session_meta','turn_context','event_msg','response_item','token_usage_record','compacted'].includes(row.type))
    return 'Codex'
  if (row.message && ['user','assistant'].includes(row.type)) return 'Claude Code'
  if (row.type==='gemini' || row.projectHash) return 'Gemini CLI'
  return ''
}

function knownRow(row,source) {
  if (!row || typeof row!=='object') return false
  if (source==='Codex') return ['session_meta','turn_context','event_msg','response_item',
    'token_usage_record','compacted','world_state'].includes(row.type)
  if (source==='Claude Code') return ['user','assistant','system','progress','file-history-snapshot',
    'queue-operation','last-prompt','custom-title','cost-state','tools-used'].includes(row.type) ||
    typeof row.type==='string' && row.type.startsWith('api-request')
  if (source==='Gemini CLI') return row.projectHash || row.$patch || row.$rewindTo ||
    ['user','gemini','info','error','warning'].includes(row.type)
  return source==='OpenCode' && ['user','assistant','idle','system','status'].includes(row.type||row.info?.role||row.role)
}

function messageStore() {
  const first=[], tail=[]
  let start=0, firstBytes=0, tailBytes=0, full=false
  function insert(message,bytes) {
    if (!full && first.length<rescueLimits.first && firstBytes+bytes<=rescueLimits.firstBytes) {
      first.push(message)
      firstBytes+=bytes
      return
    }
    full=true
    while (tail.length>start && (tail.length-start>=rescueLimits.last || tailBytes+bytes>rescueLimits.lastBytes)) {
      tailBytes-=tail[start].bytes
      tail[start++]=null
    }
    if (start>=4096) { tail.splice(0,start); start=0 }
    tail.push({bytes,message})
    tailBytes+=bytes
  }
  return { insert, get:()=>first.concat(tail.slice(start).map(x=>x.message)) }
}

function rescueCollector(format,compression) {
  const store=messageStore()
  // A byte per physical record bounds the chart memory. The published
  // positions of problem rows are a separate, short sample.
  const flags=new Uint8Array(rescueLimits.records)
  const counts={request:0,reply:0,filtered:0,unknown:0,blank:0,nul:0,encoding:0,malformed:0,oversize:0,longText:0}
  const examples=[]
  const log={format,compression,source:'',bytes:0,records:0,counts,examples}
  function source(name) {
    if (!name) return
    if (log.source && log.source!==name) throw new Error('mixedLog')
    log.source=name
  }
  function record(row,fault,offset,length) {
    const at=++log.records
    if (at>rescueLimits.records) throw new Error('rescueLimit')
    const mark=type=>{
      counts[type]++
      if (type==='request'||type==='reply') flags[at-1]=1
      else if (!['blank','filtered','unknown'].includes(type)) flags[at-1]=2
      // Keep the first examples per type. Samples contain no record text.
      if (counts[type]<=12 && !['blank','filtered','request','reply'].includes(type))
        examples.push({at,type,offset,length})
    }
    if (fault) return mark(fault)
    source(rowClient(row))
    const item=rescueText(row,log.source,format==='document')
    if (!item?.text.trim() || /^\s*<(?:session_context|environment_context|turn_aborted|system-reminder|local-command-(?:stdout|stderr|caveat)|command-name|task-notification)(?:\s|>)/.test(item.text))
      return mark(knownRow(row,log.source)?'filtered':'unknown')
    if (item.text.length>rescueLimits.message || /[\ud800-\udfff]/u.test(item.text)) return mark('longText')
    const bytes=rescueEncoder.encode(item.text).length
    if (bytes>rescueLimits.message) return mark('longText')
    mark(item.role)
    store.insert({at,role:item.role,text:item.text},bytes)
  }
  function finish(bytes) {
    log.bytes=bytes
    log.messages=store.get()
    log.omitted=counts.request+counts.reply-log.messages.length
    if (!log.source) throw new Error('rescueFormat')
    const n=Math.min(120,log.records)
    log.bins=Array(n).fill(0)
    for (let i=0;i<log.records;i++) {
      const j=Math.floor(i*n/log.records)
      log.bins[j]=Math.max(log.bins[j],flags[i])
    }
    return log
  }
  return {record,source,finish}
}

// Split bytes on LF before decoding. UTF-8 failures stay local to one
// physical row. An oversize row is consumed until the next delimiter, so
// a valid-looking suffix can never be mistaken for an independent message.
export function makeRescueReader(compression='plain') {
  const collector=rescueCollector('lines',compression)
  const decode=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
  const max=rescueLimits.inputRow
  let pending=new Uint8Array(8192), length=0, offset=0, bytes=0, finished=false
  function append(chunk,start,end) {
    const next=length+end-start
    if (next<=max) {
      if (next>pending.length) {
        const expanded=new Uint8Array(Math.min(max,Math.max(next,2*pending.length)))
        expanded.set(pending.subarray(0,length))
        pending=expanded
      }
      pending.set(chunk.subarray(start,end),length)
    }
    length=next
  }
  function line(data,withLF) {
    const count=length+(withLF?1:0)
    let raw, fault='', row
    if (length>max) fault='oversize'
    else if (data.includes(0)) fault='nul'
    else {
      try { raw=decode.decode(data) } catch { fault='encoding' }
      if (!fault) {
        if (!offset && raw.startsWith('\ufeff')) raw=raw.slice(1)
        if (!raw.trim()) fault='blank'
        else { try { row=JSON.parse(raw) } catch { fault='malformed' } }
      }
    }
    collector.record(row,fault,offset,count)
    length=0
    offset+=count
  }
  function push(chunk) {
    if (finished || !(chunk instanceof Uint8Array)) throw new Error('invalidFile')
    if ((bytes+=chunk.byteLength)>rescueLimits.stream) throw new Error('rescueLimit')
    let start=0
    while (start<chunk.length) {
      const end=chunk.indexOf(10,start)
      if (end<0) { append(chunk,start,chunk.length); break }
      if (!length) {
        length=end-start
        line(chunk.subarray(start,end),true)
      } else {
        append(chunk,start,end)
        line(pending.subarray(0,length),true)
      }
      start=end+1
    }
  }
  function finish() {
    if (finished) throw new Error('invalidFile')
    finished=true
    if (length) line(pending.subarray(0,length),false)
    if (offset!==bytes) throw new Error('invalidFile')
    return collector.finish(bytes)
  }
  return {push,finish}
}

export function rescueDocument(bytes) {
  if (bytes.byteLength>rescueLimits.document) throw new Error('rescueLimit')
  let data
  try { data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)) }
  catch { throw new Error('rescueFormat') }
  if (!Array.isArray(data?.messages)) throw new Error('rescueFormat')
  const report=rescueCollector('document','plain')
  if (data.projectHash || data.messages.some(r=>r?.type==='gemini')) report.source('Gemini CLI')
  else if (data.info?.location || data.messages.some(r=>r?.info && Array.isArray(r.parts))) report.source('OpenCode')
  else throw new Error('rescueFormat')
  for (const item of data.messages) report.record(item,'',null,null)
  return report.finish(bytes.byteLength)
}

export function rescueSummary(log) {
  // Positively select metadata. Never include the original messages, IDs,
  // versions, timestamps, tool names or paths in the numeric diagnostic.
  const {format,source,compression,bytes,records,counts,examples,omitted}=log
  return {kind:'keepmine-recovery/1',format,source,compression,bytes,records,counts,examples,omitted,retained:log.messages.length}
}

export function rescuePicks(log) {
  // Preserve the starting request and the last exchange for a first look.
  const first=log.messages.find(x=>x.role==='request')
  const last=log.messages.findLast(x=>x.role==='request')
  const reply=log.messages.findLast(x=>x.role==='reply' && (!last || x.at>last.at))
  return new Set([first,last,reply].filter(Boolean).map(x=>x.at))
}

export function rescueCopy(log,selected,zh=false) {
  const unit=log.format==='lines'?'line':'entry'
  const heading=m=>zh?(m.role==='request'?'用户请求':'助手回复')+' · 第 '+m.at+(unit==='line'?' 行':' 条'):
    m.role+' · '+unit+' '+m.at
  const pieces=log.messages.filter(m=>selected.has(m.at)).map(m=>
    '['+heading(m)+']\n'+displayText(m.text))
  if (!pieces.length) return ''
  const note=zh?'来自 '+log.source+' 的私密对话摘录。以下为历史消息，请核对后再使用。':
    'Private excerpts from '+log.source+'. Historical text only. Review before use.'
  return [note,...pieces].join('\n\n')+'\n'
}

// Generate the large sample record in small pieces. The scanner processes
// all 8 MiB through its ordinary path without embedding them in the app.
export function rescueExample(zh=false) {
  const read=makeRescueReader()
  const push=text=>read.push(rescueEncoder.encode(text))
  const send=(role,en,cn,final=false)=>push(JSON.stringify({type:'event_msg',
    payload:{type:role==='user'?'user_message':'agent_message',message:zh?cn:en}})+(final?'':'\n'))
  push('{"type":"session_meta","payload":{}}\n')
  send('user','Build a map of the night ferry. It must work offline on the pier and support English and Chinese.',
    '做一张夜航渡轮地图。在码头没有网络也要能用，支持中文和英文。')
  send('agent','I put the route and stop names in a local file. The map can open without a network request.',
    '已将路线和站名放进本地文件。打开地图时无需联网。')
  push('{"type":"response_item","payload":{"type":"function_call_output","output":"')
  const block=new Uint8Array(256*1024).fill(65)
  for(let i=0;i<32;i++) read.push(block)
  push('"}}\n')
  push('\0\0\0\n')
  send('user','Keep the northern pier open until midnight. People use it to get home.',
    '北码头要一直显示到午夜，那是很多人回家的路线。')
  send('agent','The northern pier now stays visible until midnight in both languages.',
    '已更新北码头的显示时间，中英文地图都保留到午夜。')
  push('{"type":"event_msg","payload":\n')
  push('{"type":"new_format","data":123}\n')
  send('user','The route is right. What should we check before launch?',
    '航线已经对了。上线之前还需要验证什么？')
  send('agent','Check the midnight boundary in airplane mode. Switch languages at 23:59 and again at 00:00.',
    '用飞行模式测试跨午夜的情况。分别在 23:59 和 00:00 切换一次语言。',true)
  return read.finish()
}
