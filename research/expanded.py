from collect import *
from themes import *
import re
action=re.compile(r'\b(?:undo(?:ing)?|rewind|roll[ -]?back|revert(?:ed|s|ing)?|restore checkpoint|checkpoint restore)\b|回滚|撤销|撤回',re.I)
target=re.compile(r'\b(?:files?|diffs?|patch(?:es)?|worktrees?|edits?|changes?|staged|working tree|workspace|workspaces|code changes?)\b|文件|修改|代码',re.I)
stake=re.compile(r'\b(?:my (?:own |local )?(?:work|edits?|files?|changes?)|user[’\x27s ]+(?:own |manual |local )?(?:edits?|work|files?|changes?)|manual edits?|partial(?:ly)?|uncommitted|unstaged|untracked|another session|other session|other agent|concurrent|unrelated|per[ -](?:file|turn|hunk)|individual (?:changes?|files?|edits?)|single (?:turn|edit|file|change)|specific (?:turn|edit|file|change)|lose (?:work|my)|lost (?:work|changes)|later edits?|subsequent changes|subagent edits?|newer (?:edits?|changes?|file)|data loss)\b|未提交|局部|无关|丢失|误删',re.I)
def extra():
 db=connect()
 for repo,kind,n,t,bot,cat,a,src in db.execute("select repo,kind,num,title,bot,category,author,src from threads join batches using(repo,kind) where grp in ('coding agents','editors') order by repo,num"):
    if not eligible(bot,cat) or screen(t):continue
    body=json.loads(zlib.decompress(src))['body']
    b=re.sub(r'\s+',' ',t+' '+body)
    for m in action.finditer(b):
        piece=b[max(0,m.start()-178):m.end()+178]
        if target.search(piece) and stake.search(piece):
            yield repo,kind,n,t,a,piece
            break
if __name__=='__main__':
 for r,k,n,t,a,s in extra():
    print(r.split('/')[1]+'#'+('d' if k=='discussions' else '')+str(n),(a or 'none')[:5],t[:130])
