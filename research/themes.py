"""Transparent title screens. Themes may overlap. No theme is a count of people."""
import re,unicodedata
CUES={
'stalls':r'\b(?:stuck|hangs?|hanging|stall(?:s|ed|ing)?|[a-z-]*loops?|freezes?|freezing|unresponsive|runaway|deadlocks?|never (?:ends|completes|finishes|resolves)|spins? forever)\b|卡死|卡住|死循环|无响应',
'usage':r'\b(?:quotas?|(?:token|context|credit|usage|spending) (?:limit|allowance|usage|burn|budget|bloat|growth|consumption|depletion|tracking|cost|accounting|drain)s?|(?:excessive|abnormal|fast|high|rapid) usage|billing|[0-9]+[- ]hour limit)\b|额度|用量|计费|消耗过快',
'resources':r'\b(?:memory leak|leaks? memory|out of (?:memory|space)|OOM|VRAM|memory usage|memory growth|RAM usage|high CPU|CPU usage|disk (?:full|usage|space|growth|writes?)|fills? (?:the )?disk|gigabytes)\b|内存泄漏|磁盘空间|内存占用',
'sessions':(r'\b(?:sessions?|conversations?|chats?|threads?|tasks?)\b|会话|对话',r'\b(?:disappear(?:s|ed|ing)?|missing|lost|loses?|history|resum\w*|recover\w*|export\w*|handoff|migrat\w*|vanish\w*|sync\w*)\b|历史|恢复|消失|丢失|迁移|导出'),
'rollback':r'\b(?:undo|rewind(?:ing)?|roll[- ]?back|checkpoints?|revert(?:s|ing|ed)?|uncommitted|untracked|overwr(?:it(?:e|es|ing|ten)|ote)|data loss|lost changes|deleted (?:my |all |project )?files?)\b|回滚|撤销|撤回|覆盖文件|误删|丢失代码',
'upgrades':r'\b(?:upgrad(?:es?|ed|ing)|migrat(?:es?|ed|ing|ions?)|after (?:an? |the )?update|updating (?:to|from)|downgrad\w*)\b|升级|降级|迁移'
}
CONTROL=r'\b(?:undo|rewind(?:ing)?|roll[- ]?back|checkpoints?|revert(?:s|ing|ed)?)\b|回滚|撤销|撤回'
SUBJECT=r'\b(?:files?|edits?|editing|changes?|changed|worktrees?|workspace|working[- ]tree|patch(?:es)?|snapshots?|untracked|uncommitted|subagents?|paths?|git|diffs?|turns?|sessions?|shell|code changes|restore|restoring|delete(?:s|d)?)\b|文件|代码|修改|会话'
REGEX={name:tuple(re.compile(p,re.I) for p in ((pattern,) if isinstance(pattern,str) else pattern)) for name,pattern in CUES.items()}
AUTO=re.compile(r'^(?:show and tell|showcase|sharing|announcements?|release[s]?)$',re.I)
def normalize(s):
    return unicodedata.normalize('NFKC',s).casefold().strip()
def themes(s):
    s=normalize(s)
    return [name for name,patterns in REGEX.items() if all(p.search(s) for p in patterns)]
def eligible(bot,category):
    return not bot and not AUTO.match((category or '').strip())
def screen(title):
    return re.search(CONTROL,normalize(title)) and re.search(SUBJECT,normalize(title))
