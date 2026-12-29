// Build a single offline HTML release with just Node. Sources use named
// imports from these files; the browser bundle lives in a closed scope.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { Script } from 'node:vm'
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const read = f => readFileSync(f, 'utf8').trimEnd()
const marker = read('web/mark.svg')
const pages = ['src/common','src/records','src/diff','src/unified','src/git-evidence','src/parse','src/following','src/engine','src/archive','src/history','src/usage','src/scenario',
  'src/rescue','web/coast','web/icons','web/copy','web/demo','web/versions','web/finder','web/files','web/usage','web/rescue','web/ui']
const script = [
  "(() => { 'use strict';",
  'const MARK = ' + JSON.stringify(marker) + ';',
  'const VERSION = ' + JSON.stringify(JSON.parse(read('package.json')).version) + ';',
  'const DEMO = ' + JSON.stringify({
    log: read('examples/rollout-demo.jsonl'),
    rewrites: read('examples/rewrites/session.jsonl'),
    theme: read('examples/rewrites/theme.css') + '\n',
    current: read('examples/coast/scene.json') + '\n',
    conflict: read('examples/overlap/scene.json') + '\n'
  }) + ';',
  ...pages.map(f => '\n// ' + f + '\n' + read(f + '.mjs')
    .replace(/^import \{[^}]+\} from '[^']+'\s*$/gm, '')
    .replace(/^export (?=(async function|function|const|class) )/gm, '')),
  '})();'
].join('\n')
new Script(script)
if (/<\/script/i.test(script)) throw new Error('Unexpected script terminator')
const hash = createHash('sha256').update(script).digest('base64')
const font = readFileSync('web/fonts/geist.woff2').toString('base64')
const style = read('web/style.css').replace('__FONT__', font) + '\n' + read('web/usage.css') + '\n' + read('web/rescue.css') + '\n/* Geist\n' + read('web/fonts/OFL.txt') + ' */'
const html = read('web/index.html')
  .replace('__CSP__', hash)
  .replace('__ICON__', Buffer.from(marker).toString('base64'))
  .replace('__STYLE__', () => style)
  .replace('__APP__', () => script) + '\n'
writeFileSync('docs/index.html', html)
console.log('docs/index.html · ' + Math.ceil(Buffer.byteLength(html)/1024) + ' KiB')
