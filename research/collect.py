"""Rebuild the public GitHub sample. Requires Python >=3.10 and an authenticated gh CLI.
Run outside the app. Raw Markdown can contain personal information. Do not redistribute .raw/.
"""
import datetime as dt, hashlib, json, os, re, sqlite3, subprocess, sys, time, zlib
from collections import deque
from pathlib import Path
START, END='2026-11-29T08:57:32Z','2026-12-29T08:57:32Z'
GROUPS={
'coding agents':['openai/codex','anthropics/claude-code','google-gemini/gemini-cli','anomalyco/opencode','cline/cline','Aider-AI/aider'],
'editors':['microsoft/vscode','zed-industries/zed','neovim/neovim','helix-editor/helix'],
'local AI':['ollama/ollama','ggml-org/llama.cpp','open-webui/open-webui','vllm-project/vllm','Comfy-Org/ComfyUI'],
'workflows':['n8n-io/n8n','langgenius/dify','langchain-ai/langchain','openclaw/openclaw','FlowiseAI/Flowise'],
'web frameworks':['vercel/next.js','facebook/react','vuejs/core','vitejs/vite','sveltejs/svelte','nuxt/nuxt'],
'developer tools':['microsoft/playwright','astral-sh/uv','pnpm/pnpm','docker/compose','cli/cli','oven-sh/bun'],
'self-hosted':['immich-app/immich','home-assistant/core','syncthing/syncthing','nextcloud/server','jellyfin/jellyfin','rustdesk/rustdesk']}
RAW=Path('.raw')
def connect():
    RAW.mkdir(mode=0o700,exist_ok=True)
    db=sqlite3.connect(RAW/'corpus.db',timeout=30)
    db.execute('PRAGMA journal_mode=WAL')
    db.executescript('''CREATE TABLE IF NOT EXISTS threads(
    repo text, kind text, num integer, t text, url text unique, title text, author text, bot integer,
    state text, category text, comments integer, reactions integer, votes integer, src blob, primary key(repo,kind,num));
    CREATE TABLE IF NOT EXISTS batches(repo text,kind text,grp text, canonical text,stars integer,enabled integer,
    cursor text, pages integer, done integer, newest text, oldest text, fetched text, primary key(repo,kind));''')
    return db

def graphql(q,**payload):
    for attempt in range(7):
        try:
            p=subprocess.run(['gh','api','graphql','--input','-'],input=json.dumps(dict(query=q,variables=payload)),capture_output=True,text=True,timeout=80)
            d=json.loads(p.stdout)
            if d.get('errors'): raise ValueError(str(d['errors'])[:500])
            if 'data' not in d: raise ValueError(str(d)[:150])
            return d['data']
        except (ValueError,subprocess.TimeoutExpired) as e:
            print('retry',attempt,str(e)[:500],flush=True)
            if attempt==6: raise
            time.sleep(min(90, 2**(attempt+1)))
def fetch(repo,kind,grp,db):
    previous=db.execute('select cursor,pages,newest,done from batches where repo=? and kind=?',(repo,kind)).fetchone()
    cursor,n,first,done=previous or (None,0,None,False)
    if done:return True
    qry='''query($owner:String!,$name:String!,$cursor:String){
    rateLimit{remaining cost}
    repository(owner:$owner,name:$name){
      nameWithOwner isPrivate stargazerCount hasDiscussionsEnabled hasIssuesEnabled
      PART(first:100,after:$cursor,orderBy:{field:CREATED_AT,direction:DESC}){
        pageInfo{endCursor hasNextPage} nodes{
          number createdAt url title body author{__typename login} authorAssociation
          comments{totalCount} reactions{totalCount} MORE
        }
      }
    }}'''.replace('PART',kind).replace('MORE','state stateReason' if kind=='issues' else 'category{name} upvoteCount closed isAnswered')
    data=graphql(qry,owner=repo.split('/')[0],name=repo.split('/')[1],cursor=cursor)
    info=data['repository']
    assert not info['isPrivate']
    nodes=info[kind]['nodes']
    assert all(a['createdAt']>=b['createdAt'] for a,b in zip(nodes,nodes[1:]))
    page=info[kind]['pageInfo']
    first=first or (nodes[0]['createdAt'] if nodes else None)
    last=nodes[-1]['createdAt'] if nodes else None
    done=not page['hasNextPage'] or (last and last<START)
    enabled=info['hasIssuesEnabled' if kind=='issues' else 'hasDiscussionsEnabled']
    stamp=dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')
    count=0
    with db:
        for t in nodes:
            if not START<=t['createdAt']<END: continue
            auth=t.pop('author') or {}
            name=auth.get('login','')
            anon=hashlib.sha256(name.casefold().encode()).hexdigest()[:20] if name else None
            bot=int(auth.get('__typename')=='Bot' or name.endswith('[bot]'))
            state=t.get('stateReason') or t.get('state') or ('ANSWERED' if t.get('isAnswered') else 'CLOSED' if t.get('closed') else 'OPEN')
            valid=f"https://github.com/{info['nameWithOwner']}/{kind}/{t['number']}"
            org=f"https://github.com/orgs/{info['nameWithOwner'].split('/')[0]}/discussions/{t['number']}"
            assert t['url']==valid or (kind=='discussions' and t['url']==org), t['url']
            count+=db.execute('insert or ignore into threads values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
               (repo,kind,t['number'],t['createdAt'],t['url'],t['title'],anon,bot,
                state,t.get('category',{}).get('name'),t['comments']['totalCount'],t['reactions']['totalCount'],
                t.get('upvoteCount',0),zlib.compress(json.dumps(t,ensure_ascii=False).encode(),2))).rowcount
        db.execute('insert or replace into batches values(?,?,?,?,?,?,?,?,?,?,?,?)',
         (repo,kind,grp,info['nameWithOwner'],info['stargazerCount'],enabled,page['endCursor'],n+1,done,first,last,stamp))
    print(stamp[11:19],repo,kind,n+1,count,last,'done' if done else '...',data['rateLimit']['remaining'],flush=True)
    return done
def main():
    os.umask(0o077)
    db=connect()
    jobs=deque((r,k,g) for j in range(max(map(len,GROUPS.values()))) for g,rs in GROUPS.items() for r in rs[j:j+1] for k in ['issues','discussions'] if len(sys.argv)==1 or r in sys.argv[1:])
    while jobs:
        job=jobs.popleft()
        try:
            if not fetch(*job,db): jobs.append(job)
        except Exception as e:print('FAILED',job,str(e)[:400],flush=True)
if __name__=='__main__': main()
