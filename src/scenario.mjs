// Shared by the browser example and the integration test. One session
// starts in an explicit common parent. Nothing here enumerates disk paths.
export function workspaceScenario(root='/demo/design') {
  const repos=['client','server','packages']
  const changes={}, spacing={}
  const staged=new Map(), files=new Map(), expected=new Map()
  const prefix='// staged change\n', draft='// local draft\n'
  const anchor='// palette\n', tail='// next setting\n'
  const userExtra='// manual addition\n'
  const original=['theme = "coast"','tone = "sea"','accent = "coral"','muted = "mist"']
  const updated=['theme = "dusk"','tone = "night"','accent = "violet"','muted = "shadow"']
  const body=rows=>rows.map(s=>'export const '+s+'\n')
  const patch=(at,left,right,a,b)=>({type:'update',unified_diff:
    '@@ -'+at+','+(a.length+2)+' +'+at+','+(b.length+2)+' @@\n '+left+
    a.map(s=>'-'+s).join('')+b.map(s=>'+'+s).join('')+' '+right})
  let held=''
  for (let i=0;i<14;i++) {
    const file=repos[i%3]+'/src/'+(i<3?'index':'theme-'+i)+'.ts'
    const path=root+'/'+file
    const n=i===13?1:1+(i%4)
    const old=body(original.slice(0,n)), now=body(updated.slice(0,n))
    const before=anchor+old.join('')+tail
    const manual=i===13 ? body(['theme = "handpicked"']) : now
    if (i===13) held=file
    const after=anchor+manual.join('')+tail
    const previous='export const spacing = 2\n',later='export const spacing = 4\n',end='// end\n'
    staged.set(file,prefix+before+previous+end)
    files.set(file,prefix+draft+after+later+end+userExtra)
    expected.set(file,prefix+draft+(i===13?after:before)+later+end+userExtra)
    changes[path]=patch(3,anchor,tail,old,now)
    spacing[path]=patch(4+n,tail,end,[previous],[later])
  }
  const rows=[{type:'session_meta',payload:{cwd:root}}]
  function append(turn_id,timestamp,text,edits) {
    for(const item of [{type:'UserMessage',content:[{type:'text',text}]},
      {type:'FileChange',id:'patch-'+turn_id,status:'completed',changes:edits}]) {
      rows.push({type:'event_msg',timestamp,payload:{type:'item_completed',turn_id,item}})
    }
  }
  append('theme','2026-12-10T14:32:00Z','Try a darker palette in three projects',changes)
  append('space','2026-12-10T14:37:00Z','Increase spacing in the same files',spacing)
  return {repos,held,staged,files,expected,log:rows.map(r=>JSON.stringify(r)).join('\n')+'\n'}
}
