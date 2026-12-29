"""A broader supplemental screen for the same frozen 30-day discussion sample."""
from collect import connect
from themes import eligible, normalize
import re, zlib, json
CONTROL = re.compile(
 r'\b(?:undo(?:ing|ne)?|rew[io]nd(?:ing)?|roll[ -]?back|revert(?:ed|s|ing)?|'
 r'diffs?|patch review|unreviewed|reviewed files?|changed files?|discard changes?|edit history|file history|file changes?|keep (?:the |my )?(?:changes|edits|files)|'
 r'checkpoints?|uncommitted|unstaged|untracked|(?:(?:reverse|apply|reject|discard|review)(?:ing|ed)?|per)[- ](?:a |the |my |code |these |individual )?(?:hunks?|patch(?:es)?|diffs?|edits?|changes?)|'
 r'review(?:ing)? (?:the )?(?:code )?(?:diff|changes?)|hunks?|worktree|working tree|'
 r'(?:lost|lose|restore|recover|overwrite|overwrote|deleted|deletes|recovering) (?:all |the |my |user |project |local |original |source |unsaved |new |accidentally )*(?:files?|changes?|edits?|work|data|workspaces?|code)|'
 r'manual (?:edits?|changes?)|local history|data loss)\b|'
 r'变更|修改记录|编辑记录|差异|回滚|还原|撤销|撤回|误删|未提交|覆盖文件|代码丢失|恢复文件|检查点|回退|復元|取り消し|元に戻|되돌리|실행 취소|откат|отменить|deshacer|revertir|rétablir|annuler|rückgängig|zurücksetzen|desfazer'
)
def candidates():
    db=connect()
    for repo,n,url,t,bot,cat,src in db.execute("select repo,num,url,title,bot,category,src from threads where kind='discussions' order by repo,num"):
        if not eligible(bot,cat):continue
        doc=json.loads(zlib.decompress(src))
        s=' '.join((t+' '+(doc.get('body') or '')).split())
        m=CONTROL.search(normalize(s))
        if m:yield (repo,n,url,t,s,m.start(),m.end())
if __name__=='__main__':
    for repo,n,u,title,body,a,b in candidates():
        print(repo.split('/')[1],n,title[:120])
