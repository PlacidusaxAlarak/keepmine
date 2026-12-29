#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { spawn } from 'node:child_process'
import { planTurn } from '../src/engine.mjs'
import { displayText, slash } from '../src/common.mjs'
import { parseSession } from '../src/parse.mjs'
import { prepareGitEvidence } from '../src/git-evidence.mjs'
import { discover, discoverRecent, embed, loadWorkspace, readSessionFile, sameProject, serveOnce, verifyReview } from '../src/local.mjs'
import { receipt } from '../src/archive.mjs'
import { discoverUsage, embedData, readUsageFile, onlyPath } from '../src/local.mjs'
import { parseUsage, usageManifest, exampleUsageLog, peakObservation } from '../src/usage.mjs'
import { rescueExample, rescueSummary } from '../src/rescue.mjs'
import { readRescueFile } from '../src/rescue-local.mjs'

const packagePath = file => fileURLToPath(new URL('../'+file,import.meta.url))
const version = JSON.parse(readFileSync(packagePath('package.json'),'utf8')).version
const help = 'KeepMine ' + version + ' · Undo one coding turn. Keep later edits.\n' + [
  '',
  '  keepmine --demo                    Try two edits on a lighthouse scene',
  '  keepmine --latest                  Search recent Codex and Claude Code logs',
  '  keepmine --recent                  Find turns in up to 12 project sessions',
  '                                     (Codex, Claude Code and Gemini CLI)',
  '  keepmine --session PATH            Open one log, export or Git diff',
  '  keepmine --rescue --session PATH   Read surviving messages, including large JSONL logs',
  '  keepmine --rescue --session PATH --json  Print counts and gap locations without text',
  '  git show --format= --no-color --no-textconv --no-ext-diff --full-index HEAD | keepmine --session -',
  '  Add -U60000 before HEAD for whole-file context. Limit to one path and keep the diff private.',
  '  keepmine --usage --latest          Inspect recorded counts without reading your code',
  '  keepmine --usage --session A.jsonl --compare B.jsonl',
  '',
  '  keepmine --verify review.json      Check an extracted ZIP against this project',
  '',
  '  --root DIR      Project root (default: current directory)',
  '  --only PATH     Match one exact project-relative path before opening files',
  '  --turn N        Turn number (default: latest with edits, demo: 1)',
  '  --list          List available turns without reading project files',
  '  --patch         Print a reverse patch on stdout; review before applying',
  '  --json          Print a receipt without code or prompts',
  '  --usage         Inspect Codex or Claude Code JSONL counters (--demo, --latest or --session)',
  '  --compare PATH  Compare a second log from the same client in usage mode',
  '  --text          Print usage or rescue totals in this terminal',
  '  --no-open       Print a single-use local URL without opening a browser',
  '  --remap         Explicitly compare a moved session with this new root',
  '  --version       Print version',
  '',
  'Nothing is written to your project or index. Shell effects are excluded.',
  '--latest and --recent search local agent directories for this exact project.',
  '--recent opens a local picker with prompt excerpts, paths and changed files.',
  'Use --recent --list for metadata only. Keep your session logs private.'
].join('\n')

function browser(url) {
  const args = process.platform === 'darwin' ? ['open',url] :
    process.platform === 'win32' ? ['rundll32.exe','url.dll,FileProtocolHandler',url] :
    process.env.WSL_DISTRO_NAME ? ['wslview',url] : ['xdg-open',url]
  const p = spawn(args[0],args.slice(1),{ shell:false,stdio:'ignore',detached:true })
  p.on('error',() => console.error('Open the link above in your browser.'))
  p.unref()
}
async function readPatchInput() {
  if (process.stdin.isTTY) throw new Error('Pipe a Git text diff into --session -')
  const pieces=[]
  let size=0
  for await (const piece of process.stdin) {
    size+=piece.byteLength
    if (size>4*1024*1024) throw new Error('Pipe a Git text diff up to 4 MiB.')
    pieces.push(piece)
  }
  const text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(pieces,size))
  if (!/^(?:diff --git |--- )/.test(text)) throw new Error('Expected a plain Git text diff on stdin. Use git show --format= --no-color HEAD.')
  return parseSession(text)
}
async function openReview(html,args) {
  const {url}=await serveOnce(html)
  console.log('KeepMine · local review (one use, expires in 3 minutes)\n' + url)
  if (!args['no-open']) browser(url)
}
function printUsage(profile,i) {
  const s=profile.summary, show=x=>x==null?'unknown':String(x)
  console.log((i?'B':'A')+' · '+profile.source+' · '+s.observations+' '+profile.method)
  if (s.observations) {
    console.log('Input '+s.input+' · cache reads '+show(s.read)+' · other input '+show(s.other)+' · output '+s.output)
    console.log('Median input '+s.medianInput+' · median output '+s.medianOutput)
    const peak=peakObservation(profile.rows)
    if (peak>=0) console.log('Highest input excluding reads '+profile.rows[peak].other+
      ' · observation '+(peak+1)+' · log line '+profile.rows[peak].line)
  }
  for (const item of s.byTool) console.log(item.kind+' · '+item.count+' text results · '+item.bytes+
    ' bytes · largest '+item.largest+' bytes at line '+item.line)
  if (Object.keys(profile.notes).length) console.log('Coverage notes '+JSON.stringify(profile.notes))
}
async function inspectUsage(args) {
  if (args.turn!==undefined || args.only!==undefined || args.patch || args.list || args.remap || args.recent ||
      args.json && args.text || [args.demo,args.latest,args.session].filter(Boolean).length>1)
    throw new Error('Choose --usage with --latest, --session PATH or --demo. Use either --text or --json.')
  const example=!args.latest && !args.session
  if (args.session==='-') throw new Error('Use a JSONL file path for usage mode.')
  if (args.compare && example || args.root && !args.latest)
    throw new Error('Use --compare with --latest or --session. Only --latest needs a project root.')
  const profiles=[]
  if (example) profiles.push(parseUsage(exampleUsageLog()),parseUsage(exampleUsageLog(true)))
  else if (args.latest) {
    const found=discoverUsage(realpathSync(resolve(args.root||'.')))
    profiles.push(found.profile)
    if (found.skipped) console.error('Skipped '+found.skipped+' unreadable logs or logs without supported counters.')
  } else profiles.push(readUsageFile(resolve(args.session)))
  if (args.compare) {
    const second=readUsageFile(resolve(args.compare))
    if (second.source!==profiles[0].source) throw new Error('Choose a second log from the same client.')
    profiles.push(second)
  }
  if (args.json) return console.log(JSON.stringify(usageManifest(profiles,example),null,2))
  if (args.text) {
    if (example) console.log('Synthetic example')
    profiles.forEach(printUsage)
    return console.log('Recorded local counters only. Tool sizes are UTF-8 bytes. Billing and routing require service records.')
  }
  return openReview(embedData(readFileSync(packagePath('docs/index.html'),'utf8'),{profiles,example}),args)
}
async function inspectRescue(args) {
  const supported=['rescue','session','demo','json','text','no-open']
  if (Object.keys(args).some(k=>!supported.includes(k)) || args.json && args.text ||
      args.demo && args.session!==undefined || args.session==='-' || args.session==='')
    throw new Error('Use --rescue with one explicit --session PATH or --demo. Choose --json or --text for counts.')
  const example=!args.session
  const recovery=example?rescueExample():await readRescueFile(resolve(args.session)).catch(e=>{
    if (e.code) throw new Error('rescueFile')
    throw e
  })
  if (args.json) return console.log(JSON.stringify({...rescueSummary(recovery),example},null,2))
  if (args.text) {
    if (example) console.log('Synthetic example')
    const {source,compression,records,bytes,counts,omitted}=recovery
    console.log(source+' · '+compression+' · '+records+' records · '+bytes+' decoded bytes')
    console.log(recovery.messages.length+' messages retained · '+omitted+' omitted by retention limit')
    console.log(JSON.stringify(counts))
    return console.log('Text reading copy only. No source changes or session import.')
  }
  return openReview(embedData(readFileSync(packagePath('docs/index.html'),'utf8'),{recovery,example}),args)
}

async function main() {
  const bool = { type: 'boolean' }
  const { values: args } = parseArgs({ options: {
    help: { ...bool, short:'h' }, version:bool, demo:bool, latest:bool, recent:bool, session:{type:'string'},
    verify:{type:'string'}, root:{type:'string'}, turn:{type:'string'}, list:bool, patch:bool, json:bool, 'no-open':bool, remap:bool,
    usage:bool, rescue:bool, compare:{type:'string'}, text:bool, only:{type:'string'}
  }})
  if (args.version) return console.log(version)
  if (args.help || !Object.keys(args).length) return console.log(help)
  if (args.verify) {
    if (Object.keys(args).some(k=>!['verify','root'].includes(k))) throw new Error('Use --verify with only --root DIR.')
    const n = await verifyReview(realpathSync(resolve(args.root || '.')),resolve(args.verify))
    return console.log('Verified ' + n + ' file(s). Current bytes, proposed files and patch match this review. No changes made.')
  }
  if (args.rescue) return inspectRescue(args)
  if (args.usage) return inspectUsage(args)
  if (args.compare!==undefined || args.text) throw new Error('Use --compare with --usage, or --text with --usage or --rescue.')
  if ([args.demo, args.latest, args.recent, args.session].filter(Boolean).length !== 1 ||
    [args.list,args.json,args.patch].filter(Boolean).length > 1)
    throw new Error('Choose one of --session PATH, --latest, --recent, --demo and at most one output format. See --help.')
  if (args.recent && (args.patch || args.json || args.turn !== undefined))
    throw new Error('Turn numbers repeat across logs. Use --recent for a picker, or --session PATH for one log.')
  if (args.remap && (!args.session || args.session==='-')) throw new Error('--remap requires --session PATH.')
  if (args.demo && args.root) throw new Error('The demo uses its own project folder.')
  const root = realpathSync(args.demo ? packagePath('examples/coast') : resolve(args.root || '.'))
  const only=args.only===undefined?undefined:slash(args.only).replace(/^\.\//,'')
  let session, recent
  if (args.recent) {
    recent = discoverRecent(root,only)
    session = recent.sessions[0]
    if (recent.skipped) console.error('Skipped ' + recent.skipped + ' unsupported or unreadable sessions.')
    if (recent.limited) console.error('Search capped. Older or large sessions may be missing.')
  } else if (args.latest) {
    const match = discover(root,only)
    session = match.session
    if (match.skipped) console.error('Skipped ' + match.skipped + ' unsupported or unreadable sessions.')
  } else if (args.session==='-') {
    session=onlyPath(await readPatchInput(),only)
  } else {
    const file = args.demo ? packagePath('examples/rollout-demo.jsonl') : resolve(args.session)
    session = onlyPath(readSessionFile(file, { root }),only)
    if (session.root && !args.demo && !args.remap && !sameProject(session.root, root)) {
      throw new Error('Recorded project does not match this folder. Use --root DIR or --remap for a trusted, moved copy.')
    }
  }
  if (!session.turns.length && only!==undefined) throw new Error('No recorded edit for that exact path. Use --list to check available paths.')
  if (!session.turns.length) throw new Error('No supported, completed edits. To read messages use --rescue --session PATH. ' + JSON.stringify(session.warnings))
  if (args.list) {
    for (const [i,s] of (recent?.sessions || [session]).entries()) {
      console.log((recent ? 'Session ' + (i+1) + ' · ' : '') + s.source + ' · turns with recorded file edits')
      for (const t of s.turns) console.log([t.number,t.stamp,[...new Set(t.edits.map(e=>e.path))].join(', ')].join('\t'))
    }
    return
  }
  const turn = args.turn === undefined ? (args.demo ? session.turns[0] : session.turns.at(-1)) :
    session.turns.find(t => String(t.number) === args.turn)
  if (!turn) throw new Error('No matching turn with edits. See --list.')
  const plain = args.patch || args.json
  const workspace = recent ? { turns:recent.sessions.flatMap(s=>s.turns), warnings:{} } :
    plain ? { ...session, turns: [turn] } : session
  const files = loadWorkspace(root, workspace)
  await prepareGitEvidence(session,files)
  if (recent) recent.unreadable = workspace.unreadable
  if (plain) {
    const plan = planTurn(turn, files, { session, unreadable:new Set(workspace.unreadable) })
    if (args.json) return console.log(JSON.stringify(receipt(session,turn,plan),null,2))
    console.error(session.source + ' · turn ' + turn.number + ' · ' + plan.changed +
      ' file(s) in patch · ' + plan.blocked + ' held · ' + plan.already + ' already undone')
    if (Object.keys(session.warnings).length) console.error('Coverage notes: '+JSON.stringify(session.warnings))
    if (plan.blocked) console.error('Review held items in the browser or with --json. The patch can be partial.')
    if (plan.nearby) console.error(plan.nearby + ' selected change(s) near later edits. Check their context and test together.')
    if (process.stdout.isTTY && displayText(plan.patch) !== plan.patch)
      throw new Error('Patch contains display controls. Use the browser preview or redirect stdout to a file for inspection.')
    process.stdout.write(plan.patch)
    if (plan.blocked || !plan.patch) process.exitCode = 2
    return
  }
  const template = readFileSync(packagePath('docs/index.html'),'utf8')
  return openReview(args.demo && !args.turn && !only ? template : embed(template,session,files,turn.number,recent),args)
}
main().catch(error => {
  const messages={ noUsage:'No supported usage counters or text tool results. Choose a Codex or Claude Code JSONL log.',
    rescueFile:'Use an ordinary file without links.',
    rescueChanged:'The input changed during reading. Use a stable copy.',
    rescueFormat:'No recognized session format. Try a Codex, Claude Code or Gemini CLI JSONL file or an OpenCode JSON export.',
    rescueRuntime:'Zstandard requires a Node.js runtime with built-in Zstd support, such as Node.js 24.',
    rescueCompression:'Incomplete or unsupported compressed stream. Keep the original and check a separate copy.',
    rescueWindow:'This Zstandard frame exceeds the 64 MiB window limit.',
    rescueDictionary:'This Zstandard file requires an external dictionary.',
    rescueLimit:'Up to 32 GiB of JSONL and one million lines, or a 24 MiB JSON document. Compressed inputs have additional limits.',
    unsafe:'Unsafe, private or out-of-project file path.',
    badPatch:'Invalid or incomplete Git text diff. Check all file and hunk headers.',
    unsupportedPatch:'Unsupported diff type. Choose a single-path text change without renames, modes or binary edits.',
    collision:'Conflicting file paths. Check capitalization and Unicode forms.',
    mixedLog:'Mixed clients or locations. Open one log at a time.', usageLimit:'Too many usage records for one review.' }
  const detail=Object.hasOwn(messages,error.message)?messages[error.message]:String(error.message)
  console.error('KeepMine: ' + displayText(detail).replace(/[\r\n\t]/g,' '))
  process.exitCode = 1
})
