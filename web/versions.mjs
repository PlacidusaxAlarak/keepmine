// Textareas normalize CRLF. Retain the original bytes until a field is edited.
const versions = ['before','after','currentVersion']
const uploaded = new Map()
function threeDialog() {
  uploaded.clear()
  const fields = versions.map((key,i) => '<div class="version-field"><div class="version-head"><label for="' + key +
    '"><b>'+(i+1)+'. '+[L('Before the edit','修改前'), L('After the edit','修改后'), L('Current file','当前版本')][i] +
    '</b></label>' + button('versionFile',icon('open',14)+L('Choose file','选择文件'),'text-btn','data-field="'+key+'"') +
    '<input type="file" data-version="'+key+'" id="use-'+key+'" hidden></div>' +
    '<textarea id="'+key+'" rows="4" spellcheck="false" autocorrect="off" autocapitalize="off" autocomplete="off" placeholder="'+
    [L('Original text','原始内容'), L('The change to undo','需要撤回的改动'), L('Includes your later edits','包含你后续的修改')][i]+
    '"></textarea></div>').join('')
  dialog(L('Compare three versions','比较三个版本'),'<p>' +
    L('Supply the same file at three points in time. KeepMine will try to undo only the difference between the first two.',
      '提供同一个文件在三个时间点的内容。KeepMine 会尝试只撤回前两个版本之间的差异。') +
    '</p><label for="relativeName">' + L('Project-relative path','项目内相对路径') +
    '</label><input id="relativeName" type="text" autocomplete="off" spellcheck="false" placeholder="src/example.txt" value="example.txt">' +
    fields + '<div class="dialog-buttons">' + button('fillExample', L('Fill an example','填入示例'), 'btn') +
    button('compareVersions', L('Compare','开始比较') + icon('arrow',15),'btn black') + '</div>', 'wide')
}
async function versionFile(field,file) {
  if (!file) return
  try {
    if (file.size>limits.text) throw new Error('textLimit')
    const area = el(field)
    const text = decodeText(await file.arrayBuffer())
    if (!area.isConnected) return
    area.value = text
    uploaded.set(field,text)
    if (el('relativeName').value==='example.txt') el('relativeName').value=file.name
  } catch (e) { problem(why(e.message)) }
}
function fillExample() {
  uploaded.clear()
  el('relativeName').value = 'theme.css'
  const old = '.hero {\n  color: teal;\n  margin: 8px;\n}\n'
  el('before').value = old
  el('after').value = old.replace('teal','gray')
  el('currentVersion').value = el('after').value.replace('8px','24px')
}
function runVersions() {
  const path = el('relativeName').value.trim()
  const [before, after, latest] = versions.map(k => uploaded.get(k) ?? el(k).value)
  if (versions.some(k => !uploaded.has(k) && !el(k).value)) {
    return problem(L('Supply all three versions. Use a file for an intentional empty version.',
      '请提供三个版本。如果某一版本为空，请选择一个空文件。'))
  }
  const s = compareVersions(path,before,after)
  if (!checkedText(latest)) throw new Error('textLimit')
  getReview(s,new Map([[path,latest]]))
}
