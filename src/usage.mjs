import { limits, rootName } from './common.mjs'
import { jsonLines } from './records.mjs'

// Usage mode is deliberately separate from file recovery. Its results may
// contain only fixed labels, numbers, nulls, booleans and numeric versions.
// Do not pass prompts, identifiers, tool text, names or paths through to UI.
const profileMax = 25_000
const meterFields = ['input','output','read','write','reasoning']
const counter = n => Number.isSafeInteger(n) && n >= 0 && n <= 50_000_000_000
const idKey = s => typeof s === 'string' && s.length <= 200 ? s : ''
const countOrNull = n => n == null ? null : n

function validCounts(input,output,read,write,reasoning) {
  if (!counter(input) || !counter(output) || ![read,write,reasoning].every(n=>n===null || counter(n)) ||
      (read || 0)+(write || 0)>input || (reasoning || 0)>output) return null
  return { input, output, read, write, reasoning }
}

// Codex reads and writes are subsets of input. Reasoning is part of output.
function codexCounters(u) {
  if (!u || !counter(u.input_tokens) || !counter(u.output_tokens) ||
      u.total_tokens != null && u.input_tokens + u.output_tokens !== u.total_tokens) return null
  return validCounts(u.input_tokens,u.output_tokens,countOrNull(u.cached_input_tokens),
    countOrNull(u.cache_write_input_tokens),countOrNull(u.reasoning_output_tokens))
}

// Claude's input_tokens excludes both cache fields. Avoid inferring zero
// when a client does not record them. The cache_creation subfields are a
// breakdown of writes and must never be added a second time.
function claudeCounters(u) {
  if (!u) return null
  const {input_tokens:fresh,cache_read_input_tokens:read,cache_creation_input_tokens:write}=u
  if (![fresh,read,write].every(counter)) return null
  return validCounts(fresh+read+write,u.output_tokens,read,write,countOrNull(u.output_tokens_details?.thinking_tokens))
}

function differenceCounts(a,b) {
  const values=meterFields.map(k=>a[k]===null || b[k]===null ? null : b[k]-a[k])
  return validCounts(...values)
}

function usageTool(name) {
  if (['exec_command','shell','shell_command','write_stdin','Bash','PowerShell'].includes(name)) return 'shell'
  if (['read_file','Read','Glob','Grep','list_dir','grep_files'].includes(name)) return 'read'
  if (['apply_patch','Edit','Write','MultiEdit','NotebookEdit'].includes(name)) return 'edit'
  if (['web_search','WebSearch','WebFetch'].includes(name)) return 'web'
  return 'other'
}

const usageEncoder = new TextEncoder()
function resultBytes(content) {
  if (typeof content==='string') return usageEncoder.encode(content).byteLength
  if (!Array.isArray(content)) return null
  let bytes=0, any=false
  for (const c of content) if (c?.type==='text' && typeof c.text==='string') {
    bytes+=usageEncoder.encode(c.text).byteLength
    any=true
  }
  return any?bytes:null
}

function usageWindow(slot,line) {
  if (!slot || !Number.isFinite(slot.used_percent) || slot.used_percent < 0 || slot.used_percent > 100 ||
      !Number.isInteger(slot.window_minutes) || slot.window_minutes <= 0 || slot.window_minutes>525600) return null
  return {line, minutes:slot.window_minutes, percent:slot.used_percent}
}

function aggregateCount(rows,key) {
  let n=0
  for (const row of rows) {
    if (row[key]===null) return null
    n+=row[key]
  }
  return rows.length?n:null
}

function medianMeter(values) {
  if (!values.length || values.includes(null)) return null
  const list=values.slice().sort((a,b)=>a-b)
  const mid=list.length>>1
  return list.length%2?list[mid]:(list[mid]+list[mid-1])/2
}

export function usageSummary(rows,tools) {
  const totals=Object.fromEntries(meterFields.map(k=>[k,aggregateCount(rows,k)]))
  const total=rows.length ? totals.input+totals.output : null
  const other=totals.read===null ? null : totals.input-totals.read
  const rate=totals.input && totals.read!==null ? Math.round(10000*totals.read/totals.input)/100 : null
  const byTool=new Map()
  for (const item of tools) {
    const group=byTool.get(item.kind)||{kind:item.kind,count:0,bytes:0,largest:0,line:item.line}
    group.count++
    group.bytes+=item.bytes
    if (group.largest<item.bytes) { group.largest=item.bytes; group.line=item.line }
    byTool.set(item.kind,group)
  }
  return {
    observations:rows.length, ...totals, total, other, cacheReadPercent:rate,
    medianInput:medianMeter(rows.map(r=>r.input)),
    medianOther:medianMeter(rows.map(r=>r.other)),
    medianOutput:medianMeter(rows.map(r=>r.output)),
    toolResults:tools.length, toolBytes:tools.length ? tools.reduce((sum,t)=>sum+t.bytes,0) : null,
    medianToolBytes:medianMeter(tools.map(t=>t.bytes)),
    byTool:[...byTool.values()].sort((a,b)=>b.bytes-a.bytes)
  }
}

export function makeUsageReader({onRoot}={}) {
  let source='', root='', mixedRoots=false, previous=null, ended=false
  const modern=new Map(), legacy=[], oldWarnings={}, notes={}
  const pending=new Map(), seen=new Set(), tools=[], versions=new Set()
  let primary=null, secondary=null, modernSeen=false
  function warn(key,where=notes) { where[key]=(where[key]||0)+1 }
  function agent(name) {
    if (source && name!==source) throw new Error('mixedLog')
    source=name
  }
  function location(cwd) {
    if (typeof cwd!=='string' || !cwd || cwd.length>2048) return
    const next=rootName(cwd)
    if (root && next!==root) mixedRoots=true
    else root=next
  }
  function version(s) {
    if (versions.size<8 && typeof s==='string' && /^\d{1,3}\.\d{1,4}\.\d{1,4}$/.test(s)) versions.add(s)
  }
  function request(id,name) {
    if (pending.size>=profileMax*2 && !pending.has(id)) throw new Error('usageLimit')
    if (idKey(id)) pending.set(id,usageTool(name))
  }
  function output(id,text,line) {
    if (!idKey(id) || seen.has(id)) return
    const bytes=resultBytes(text)
    if (bytes===null) return warn('nonText')
    if (tools.length>=profileMax) throw new Error('usageLimit')
    seen.add(id)
    tools.push({line,kind:pending.get(id) || 'other',bytes})
    pending.delete(id)
  }
  function response(id,counts,line) {
    if (!id || !counts || counts.input+counts.output===0) return warn('invalid')
    const prior=modern.get(id)
    if (prior) {
      if (meterFields.every(k=>prior[k]===counts[k])) return warn('copies')
      if (source==='Codex') {
        // A repeated response ID with conflicting data is unreliable.
        prior.omit=true
        return warn('conflicts')
      }
      // Claude can write one message several times as it streams. Count
      // its last complete counters once, preserving the original ordering.
      Object.assign(prior,counts,{lastLine:line})
      return warn('updates')
    }
    if (modern.size>=profileMax) throw new Error('usageLimit')
    modern.set(id,{line,...counts})
  }
  function snapshot(p,line) {
    const limit=p.rate_limits
    if (limit && (!limit.limit_id || limit.limit_id==='codex')) {
      primary=usageWindow(limit.primary,line) || primary
      secondary=usageWindow(limit.secondary,line) || secondary
    }
    if (modernSeen || !p.info) return
    const total=codexCounters(p.info.total_token_usage)
    if (!total) return warn('invalid',oldWarnings)
    const prior=previous
    if (total.input+total.output===0) {
      if (prior) warn('reset',oldWarnings)
      return
    }
    let change=total
    if (prior) {
      if (prior.input===total.input && prior.output===total.output) return warn('copies',oldWarnings)
      change=differenceCounts(prior,total)
      // Keep the previous high water mark. A lower snapshot might be a
      // replay of an older observation, and a later recovery must not count
      // the same tokens twice. A real reset may leave a gap, which we flag.
      if (!change) return warn('reset',oldWarnings)
    } else {
      const last=codexCounters(p.info.last_token_usage)
      if (last && (last.input!==total.input || last.output!==total.output)) {
        if (last.input>total.input || last.output>total.output) return warn('invalid',oldWarnings)
        change=last
        warn('partial',oldWarnings)
      }
    }
    previous=total
    if (legacy.length>=profileMax) throw new Error('usageLimit')
    legacy.push({line,...change})
  }
  function record(row,line) {
    if (!row || typeof row!=='object') return warn('broken')
    const p=row.payload
    if (row.type==='session_meta') {
      agent('Codex'); location(p?.cwd); version(p?.cli_version)
    } else if (row.type==='turn_context') {
      agent('Codex'); location(p?.cwd)
    } else if (row.type==='token_usage_record') {
      agent('Codex')
      if (!modernSeen && legacy.length) warn('earlierSnapshots')
      modernSeen=true
      response(idKey(p?.response_id),codexCounters(p?.usage),line)
    } else if (row.type==='event_msg' && p?.type==='token_count') {
      agent('Codex')
      snapshot(p,line)
    } else if (row.type==='response_item' && p) {
      agent('Codex')
      if (['function_call','custom_tool_call'].includes(p.type)) request(p.call_id,p.name)
      if (['function_call_output','custom_tool_call_output'].includes(p.type)) output(p.call_id,p.output,line)
    } else if ((row.type==='user' || row.type==='assistant') && row.message) {
      agent('Claude Code'); location(row.cwd); version(row.version)
      const message=row.message
      if (row.type==='assistant' && message.usage)
        response(idKey(message.id) || idKey(row.requestId),claudeCounters(message.usage),line)
      if (!Array.isArray(message.content)) return
      for (const item of message.content) {
        if (row.type==='assistant' && item?.type==='tool_use') request(item.id,item.name)
        if (row.type==='user' && item?.type==='tool_result') output(item.tool_use_id,item.content,line)
      }
    }
  }
  const stream=jsonLines(record,warn)
  function finish() {
    if (ended) throw new Error('noUsage')
    ended=true
    stream.finish()
    if (!source) throw new Error('noUsage')
    if (!mixedRoots && root) onRoot?.(root)
    if (mixedRoots) warn('roots')
    const fallback=source==='Codex' && !modernSeen
    if (fallback) Object.assign(notes,oldWarnings)
    const rows=fallback ? legacy : [...modern.values()].filter(r=>!r.omit)
    if (!rows.length && !tools.length) throw new Error('noUsage')
    let i=0
    for (const row of rows) {
      row.other=row.read===null?null:row.input-row.read
      row.beforeBytes=null
      row.beforeResults=0
      while (i<tools.length && tools[i].line<row.line) {
        row.beforeBytes=(row.beforeBytes || 0)+tools[i++].bytes
        row.beforeResults++
      }
    }
    return { format:'keepmine/usage/1', source, method:!rows.length?'tools':fallback?'intervals':
      source==='Codex'?'responses':'messages',versions:[...versions],
      notes,summary:usageSummary(rows,tools),rows,tools,windows:[primary,secondary].filter(Boolean) }
  }
  return {push:stream.push,finish}
}

export function parseUsage(text,options) {
  if (typeof text!=='string' || text.length>limits.log) throw new Error('logLimit')
  const reader=makeUsageReader(options)
  reader.push(text)
  return reader.finish()
}

// The JSON export intentionally omits account-level percentage snapshots.
export function usageManifest(profiles,example=false) {
  return {format:'keepmine/usage-bundle/1',example,
    runs:profiles.map(({windows,...rest})=>rest)}
}

export function peakObservation(rows,metric='other') {
  let best=-1
  for (let i=0;i<rows.length;i++) if (rows[i][metric]!=null && (best<0 || rows[i][metric]>rows[best][metric])) best=i
  return best
}

// Synthetic stream for the optional usage example. Both runs have the same
// number of calls. In A the sixth call follows a long shell result and has
// no cache reads. No network, customer or billing data is used.
export function exampleUsageLog(smaller=false) {
  const inputs=smaller ? [3200,4180,5620,6325,7180,8060,9480,10150,11300,12160] :
    [3200,4180,5620,6325,7180,29840,31260,31930,33080,33940]
  const reads=smaller ? [0,2944,3968,5376,6016,6912,7808,9216,9856,11008] :
    [0,2944,3968,5376,6016,0,29568,30976,31616,32896]
  const out=[440,198,290,105,228,412,122,340,275,85]
  const resultSizes=[0,1250,784,410,1468,smaller?1180:82032,524,824,1084,480]
  const lines=[{type:'session_meta',payload:{cli_version:'0.177.4',cwd:'/demo/coast'}}]
  for (const [i,input_tokens] of inputs.entries()) {
    const call_id='example-'+i
    if (i) {
      lines.push({type:'response_item',payload:{type:'function_call',call_id,name:i%2?'exec_command':'read_file'}})
      lines.push({type:'response_item',payload:{type:'function_call_output',call_id,output:'x'.repeat(resultSizes[i])}})
    }
    lines.push({type:'token_usage_record',payload:{response_id:call_id,usage:{
      input_tokens, output_tokens:out[i], cached_input_tokens:reads[i],
      reasoning_output_tokens:Math.floor(out[i]/4), cache_write_input_tokens:0,total_tokens:input_tokens+out[i]
    }}})
  }
  return lines.map(x=>JSON.stringify(x)).join('\n')+'\n'
}
