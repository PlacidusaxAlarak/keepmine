#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { spawn } from 'node:child_process'
import { planTurn } from '../src/engine.mjs'
import { displayText } from '../src/common.mjs'
import { discover, discoverRecent, embed, loadWorkspace, readSessionFile, sameProject, serveOnce, verifyReview } from '../src/local.mjs'
import { receipt } from '../src/archive.mjs'

const packagePath = file => fileURLToPath(new URL('../'+file,import.meta.url))
const version = JSON.parse(readFileSync(packagePath('package.json'),'utf8')).version
const help = 'KeepMine ' + version + ' · Undo one coding turn. Keep later edits.\n' + [
  '',
  '  keepmine --demo                    Try two edits on a lighthouse scene',
  '  keepmine --latest                  Search recent Codex and Claude Code logs',
  '  keepmine --recent                  Find turns in up to 12 project sessions',
  '                                     (Codex, Claude Code and Gemini CLI)',
  '  keepmine --session PATH            Open one log, export or Git diff',
  '',
  '  keepmine --verify review.json      Check an extracted ZIP against this project',
  '',
  '  --root DIR      Project root (default: current directory)',
  '  --turn N        Turn number (default: latest with edits, demo: 1)',
  '  --list          List available turns without reading project files',
  '  --patch         Print a reverse patch on stdout; review before applying',
  '  --json          Print a receipt without code or prompts',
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
async function main() {
  const bool = { type: 'boolean' }
  const { values: args } = parseArgs({ options: {
    help: { ...bool, short:'h' }, version:bool, demo:bool, latest:bool, recent:bool, session:{type:'string'},
    verify:{type:'string'}, root:{type:'string'}, turn:{type:'string'}, list:bool, patch:bool, json:bool, 'no-open':bool, remap:bool
  }})
  if (args.version) return console.log(version)
  if (args.help || !Object.keys(args).length) return console.log(help)
  if (args.verify) {
    if (Object.keys(args).some(k=>!['verify','root'].includes(k))) throw new Error('Use --verify with only --root DIR.')
    const n = await verifyReview(realpathSync(resolve(args.root || '.')),resolve(args.verify))
    return console.log('Verified ' + n + ' file(s). Current bytes, proposed files and patch match this review. No changes made.')
  }
  if ([args.demo, args.latest, args.recent, args.session].filter(Boolean).length !== 1 ||
    [args.list,args.json,args.patch].filter(Boolean).length > 1)
    throw new Error('Choose one of --session PATH, --latest, --recent, --demo and at most one output format. See --help.')
  if (args.recent && (args.patch || args.json || args.turn !== undefined))
    throw new Error('Turn numbers repeat across logs. Use --recent for a picker, or --session PATH for one log.')
  if (args.remap && !args.session) throw new Error('--remap requires --session PATH.')
  if (args.demo && args.root) throw new Error('The demo uses its own project folder.')
  const root = realpathSync(args.demo ? packagePath('examples/coast') : resolve(args.root || '.'))
  let session, recent
  if (args.recent) {
    recent = discoverRecent(root)
    session = recent.sessions[0]
    if (recent.skipped) console.error('Skipped ' + recent.skipped + ' unsupported or unreadable sessions.')
    if (recent.limited) console.error('Search capped. Older or large sessions may be missing.')
  } else if (args.latest) {
    const match = discover(root)
    session = match.session
    if (match.skipped) console.error('Skipped ' + match.skipped + ' unsupported or unreadable sessions.')
  } else {
    const file = args.demo ? packagePath('examples/rollout-demo.jsonl') : resolve(args.session)
    session = readSessionFile(file, { root })
    if (session.root && !args.demo && !args.remap && !sameProject(session.root, root)) {
      throw new Error('Recorded project does not match this folder. Use --root DIR or --remap for a trusted, moved copy.')
    }
  }
  if (!session.turns.length) throw new Error('No supported, completed edits. Try a different log. ' + JSON.stringify(session.warnings))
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
  if (recent) recent.unreadable = workspace.unreadable
  if (plain) {
    const plan = planTurn(turn, files, { unreadable:new Set(workspace.unreadable) })
    if (args.json) return console.log(JSON.stringify(receipt(session,turn,plan),null,2))
    console.error(session.source + ' · turn ' + turn.number + ' · ' + plan.changed +
      ' file(s) in patch · ' + plan.blocked + ' held · ' + plan.already + ' already undone')
    if (Object.keys(session.warnings).length) console.error('Coverage notes: '+JSON.stringify(session.warnings))
    if (plan.blocked) console.error('Review held items in the browser or with --json. The patch can be partial.')
    if (process.stdout.isTTY && displayText(plan.patch) !== plan.patch)
      throw new Error('Patch contains display controls. Use the browser preview or redirect stdout to a file for inspection.')
    process.stdout.write(plan.patch)
    if (plan.blocked || !plan.patch) process.exitCode = 2
    return
  }
  const template = readFileSync(packagePath('docs/index.html'),'utf8')
  const { url } = await serveOnce(args.demo && !args.turn ? template : embed(template,session,files,turn.number,recent))
  console.log('KeepMine · local review (one use, expires in 3 minutes)\n' + url)
  if (!args['no-open']) browser(url)
}
main().catch(error => {
  console.error('KeepMine: ' + displayText(String(error.message)).replace(/[\r\n\t]/g,' '))
  process.exitCode = 1
})
