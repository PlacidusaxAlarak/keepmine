const sample = parseSession(DEMO.log, { label: 'rollout-demo.jsonl' })
const demo = { index: 0, conflict: false, split: 28, tab: 'scene', skip: new Set(), undone: false }
let demoPlan
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let motion = 0, sweep = 0
function stopMotion() {
  cancelAnimationFrame(motion)
  cancelAnimationFrame(sweep)
}
function demoTitle(i) {
  return [L('Simplify the night sky','简化夜空'),L('Add a sailboat','加一艘帆船'),L('Build a lighthouse','画一座灯塔')][i]
}
function tinyToggle(a, i) {
  const conflict = !!a.reason
  const labels = demo.index === 0 ? [['aurora','false','true'],['stars',demo.conflict?'88':'18','320']] :
    [['sailboat','true','false']]
  const [name, now, old] = labels[i]
  return button('block', '<span class="box">' + (conflict ? icon('lock',13) : a.selected ? icon('check',13) : '') +
    '</span><code>' + name + '</code><span class="value"><span>' + now + '</span>' +
    (conflict ? '<small>' + L('Kept','保留') + '</small>' : icon('arrow',13) + '<b>' + old + '</b>') + '</span>',
    'mini-edit ' + (conflict ? 'protected' : a.selected ? 'on' : ''), 'data-id="' + a.id + '" aria-pressed="' + a.selected +
      '" ' + (conflict ? 'disabled title="'+esc(why(a.reason))+'"' : ''))
}
function timeline(index) {
  const selected = index === demo.index, human = index === 2
  const state = human ? 'human' : selected ? 'selected' : 'inactive'
  return '<div class="turn ' + state + '"><div class="rail-icon">' + icon(human ? 'edit' : selected ? 'undo' : 'auto', 15) +
    '</div><div class="turn-body">' +
    button('turn','<span class="turn-meta">' + (human ? L('You', '你') : 'Codex') + '<span class="dot-sep">·</span>' +
      ['14:32','14:37','14:43'][index] + (selected ? '<span class="chosen">' +
        (demo.undone ? L('Undone', '已撤回') : L('Selected','已选')) + '</span>' :
      '<span class="kept">' + icon(human ? 'lock' : 'check',12) + L('Kept','保留') + '</span>') +
      '</span><span class="turn-title">' + demoTitle(index) + '</span>', 'turn-name',
      human ? 'disabled' : 'data-n="'+index+'" aria-pressed="'+selected+'"') +
    (selected ? '<div class="tiny-list">' + demoPlan.files[0].actions.map(tinyToggle).join('') + '</div>' : '') +
    (human && demo.conflict ? '<div class="overlap-note">' + L('Also edited the star count.','还改动了星星数量。') + '</div>' : '') +
    '</div></div>'
}
function renderDemo() {
  stopMotion()
  const live = demo.conflict ? DEMO.conflict : DEMO.current
  demoPlan = planTurn(sample.turns[demo.index], new Map([[DEMO_NAME, live]]), { session:sample, skip:demo.skip })
  const scene = demo.tab === 'scene'
  const card = document.getElementById('main')
  const count = demoPlan.selected
  card.innerHTML = '<section class="hero"><div><h1>' +
    L('Undo the AI edit. <em>Keep yours.</em>', '撤回 AI 的改动，<em>保留你的。</em>') +
    '</h1><p>' + L('Pick a past turn. Preview a patch that leaves later edits in place.',
     '选择过去的某一轮，预览撤回补丁，保留之后的修改。') + '</p></div>' +
    '<div class="entry">' + button('open', icon('open',19) + L('Open session','打开会话'), 'btn black big') +
    button('cli', icon('terminal',16) + L('Use the CLI','命令行用法'), 'text-btn') + '</div></section>' +
    '<section class="studio" aria-label="' + L('Interactive demo','交互演示') + '">' +
    '<div class="studio-top"><div class="example-name"><span class="live-dot"></span>' +
      L('Interactive demo','交互演示') + '<span class="crumb">/</span><span class="filename">' +
      icon('file',15) + DEMO_NAME + '</span></div>' +
    '<div class="studio-tools"><div class="segment">' +
      button('scene',icon('compare',15)+L('Preview','预览'),scene?'active':'','aria-pressed="'+scene+'"') +
      button('patch',icon('code',15)+L('Patch','补丁'),!scene?'active':'','aria-pressed="'+!scene+'"') + '</div>' +
      button('reset',icon('reset',17),'square',aria(L('Reset demo','重置演示'))) + '</div></div>' +
    '<div class="stage"><aside class="history"><div class="eyebrow">' + L('Edit history','改动记录') + '</div>' +
    '<div class="timeline">' + [0,1,2].map(timeline).join('') + '</div>' +
    button('conflict','<span class="switch"><i></i></span>' + L('Simulate a conflict','模拟修改冲突'),
      'conflict-toggle','role="switch" aria-checked="'+demo.conflict+'"') +
    '</aside><div class="preview-column"><div class="preview-window">' + (scene ?
      '<div class="landscape"><canvas id="scene" width="600" height="310" aria-hidden="true"></canvas>' +
      '<span class="sky-label left-label">' + L('Current','当前') + '</span>' +
      '<span class="sky-label right-label">' + (demo.undone ? L('Undone','已撤回') : L('Preview','撤回预览')) +
      '</span><span class="split-line"><span>' + icon('split',20) + '</span></span>' +
      '<input id="scrub" type="range" min="0" max="100" value="'+demo.split+'" ' +
      aria(L('Drag to compare the current and proposed sky','拖动查看当前画面和撤回结果')) + '></div>' :
      '<div class="demo-patch">' + (demoPlan.patch ? renderPatch(demoPlan.patch) :
        '<p class="empty">' + L('Select an edit to see a patch.','选择改动后查看补丁。') + '</p>') + '</div>') +
      '</div><div class="preview-footer"><div class="status" role="status">' +
      '<span class="status-icon ' + (demoPlan.blocked ? 'amber' : '') + '">' +
      icon(demoPlan.blocked ? 'warn' : 'checkCircle',19) + '</span><div><strong>' +
      (demo.undone ? L('Done in the demo','演示已撤回') : quantity(count,'change selected','changes selected','处改动已选')) +
      '</strong><div>' + (demoPlan.blocked ? L('Your star count wins the conflict.','星星数量有冲突，保留你的版本。') :
        L('Your lighthouse stays.','你画的灯塔还在。')) +
      '</div></div></div><div class="demo-actions">' +
      (demo.undone || !scene ?
        button('export',icon('download',17)+L('Export','导出'),'btn orange',!demoPlan.patch?'disabled':'') :
        button('undo',icon('undo',19)+L('Undo this turn','撤回这一轮'),'btn orange',count?'':'disabled')) +
      (demo.undone ? button('back',icon('reset'),'square',aria(L('Compare again','重新对比'))) : '') +
      '</div></div></div></div></section>' +
    '<div class="under"><span>' + icon('shield',17) + L('Local processing. Your files stay on this device.','仅在本机处理，文件不会上传。') +
    '</span><div class="under-actions">'+button('rescue',icon('history',15)+L('Recover chat','找回对话'),'text-btn')+
    button('usage',icon('meter',15)+L('Inspect tokens','分析用量'),'text-btn')+
    (demo.conflict || demo.undone || !scene ?
      button('inspect',L('Inspect these edits','逐行审阅这次改动') + icon('arrow',15),'text-btn') :
      button('how',L('How does it work?','查看工作原理') + icon('arrow',15),'text-btn')) + '</div></div>' +
    '<div class="formats" aria-label="Formats">' + ['Codex','Claude Code','Gemini CLI','OpenCode','Git diff'].map(name =>
      '<span>' + name + '</span>').join('') + '</div>'
  if (scene) showLandscape(JSON.parse(live), JSON.parse(demoPlan.files[0].proposed))
}

function showLandscape(current, proposed) {
  const canvas = document.getElementById('scene')
  const parent = canvas.parentElement, slider = document.getElementById('scrub')
  const left = paintCoast(current), right = paintCoast(proposed)
  const c = canvas.getContext('2d')
  c.imageSmoothingEnabled = false
  let last = 0
  function draw(ms) {
    if (document.hidden || ms && ms - last < 75) {
      if (!reduced.matches) motion = requestAnimationFrame(draw)
      return
    }
    last = ms
    const w = Math.round(demo.split*6)
    c.drawImage(right,0,0)
    if (w) c.drawImage(left,0,0,w,VIEW_H,0,0,w,VIEW_H)
    const time = (ms||0)/1000
    c.globalCompositeOperation = 'lighter'
    const r = stream(31)
    for (let i=0;i<95;i++) {
      const x = r()*600|0, y = r()*155|0
      const shine = Math.pow(Math.max(0,Math.sin(time*(.9+r()) + i*.8)),12)
      if (shine < .09 || x < w && i%4) continue
      c.globalAlpha = shine*.66
      c.fillStyle = '#ffedba'
      c.fillRect(x,y,1,1)
      if (i%5===0) { c.fillRect(x-1,y,3,1); c.fillRect(x,y-1,1,3) }
    }
    for(let i=0; i<120; i++){
      const y=212+r()*98|0
      const x=103+r()*320 + Math.sin(time+i)*(y-200)*.085|0
      if (x>367 && y<272 || x<160 && y<228) continue
      c.globalAlpha = .1 + .09*Math.sin(i+.8*time)
      c.fillStyle=i%5===0?'#ffcc8a':'#71cede'
      c.fillRect(x,y,2+r()*9|0,1)
    }
    c.globalAlpha = 1
    c.globalCompositeOperation = 'source-over'
    if (!reduced.matches) motion = requestAnimationFrame(draw)
  }
  function position(n) {
    demo.split = Math.min(100,Math.max(0,n))
    slider.value = String(Math.round(n))
    parent.style.setProperty('--split', demo.split+'%')
    parent.classList.toggle('hide-left',demo.split<16)
    parent.classList.toggle('hide-right',demo.split>82)
    parent.classList.toggle('hide-handle',demo.split<=0 || demo.split>=100)
    cancelAnimationFrame(motion)
    draw(0)
  }
  slider.addEventListener('input', () => { cancelAnimationFrame(sweep); position(+slider.value) })
  if (demo.undone && !reduced.matches && demo.split > 0) {
    const start = performance.now(), from = demo.split
    const glide = now => {
      const t = Math.min(1,Math.max(0,(now-start)/680))
      position(from*(1-t*t*(3-2*t)))
      if(t<1) sweep=requestAnimationFrame(glide)
    }
    sweep=requestAnimationFrame(glide)
  } else position(demo.undone ? 0 : demo.split)
}
function demoAction(key, data) {
  if (key === 'turn') {
    demo.index = +data.n; demo.skip.clear(); demo.undone = false; demo.split = demo.index === 0 ? 28 : 49
  } else if (key === 'conflict') {
    demo.conflict = !demo.conflict; demo.skip.clear(); demo.index=0; demo.undone=false; demo.split=28
  } else if (key === 'block') {
    if (demo.skip.has(data.id)) demo.skip.delete(data.id)
    else demo.skip.add(data.id)
    demo.undone = false
    if (demo.split < 5 || demo.split > 95) demo.split = 28
  } else if (key === 'undo') {
    demo.undone = true
    if (demo.split<55) demo.split = 100
  } else if (key === 'back' || key === 'reset') {
    demo.undone = false; demo.split = 28; demo.tab = 'scene'
    if (key === 'reset') { demo.index = 0; demo.skip.clear(); demo.conflict = false }
  } else if (key === 'patch' || key === 'scene') demo.tab = key
  else return
  renderDemo()
}
