"""Recalculate metrics from a fresh copy of .raw/corpus.db. Stdlib only."""
from collections import Counter
from datetime import datetime, timedelta
import csv,gzip,io,json,re,zlib
from pathlib import Path
from collect import connect, START, END, GROUPS
from themes import screen, normalize, eligible, themes, CUES
from labels import LABELS
OUT=Path('results')
OUT.mkdir(exist_ok=True)
def save(name,items):
    with (OUT/name).open('w',encoding='utf-8',newline='') as f:
        c=csv.DictWriter(f,list(items[0]),lineterminator='\n');c.writeheader();c.writerows(items)
def count_users(rows):
    return len(set(r['author'] for r in rows if r['author']))
def scope(rows):
    return {'posts':len(rows),'issues':sum(r['kind']=='issues' for r in rows),'discussions':sum(r['kind']=='discussions' for r in rows),
        'accounts':count_users(rows),'repositories':len({r['repo'] for r in rows})}
def main():
    db=connect()
    assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
    n=sum(map(len,GROUPS.values()))
    jobs=db.execute('select count(*),sum(done),sum(pages) from batches').fetchone()
    assert jobs[0]==jobs[1]==2*n,('Incomplete pagination. Rerun collect.py.',jobs)
    assert datetime.fromisoformat(END)-datetime.fromisoformat(START)==timedelta(days=30)
    repos={}
    for repo,canon,grp,stars,streams in db.execute('select repo,canonical,grp,max(stars),count(*) from batches group by 1,2,3 order by 3,2'):
        assert streams==2
        repos[repo]=dict(repository=canon,group=grp,stars=stars)
    assert len(repos)==n
    rows=[]; urls=set(); ids=set(); missing_body=0
    for repo,kind,num,t,url,title,author,bot,state,cat,src in db.execute(
        'select repo,kind,num,t,url,title,author,bot,state,category,src from threads order by repo,kind,num'):
        owner=repos[repo]['repository']
        assert START<=t<END and title.strip() and kind in ('issues','discussions')
        assert (owner,kind,num) not in ids and url not in urls
        ids.add((owner,kind,num));urls.add(url)
        assert url in (f'https://github.com/{owner}/{kind}/{num}',f'https://github.com/orgs/{owner.split("/")[0]}/discussions/{num}')
        node=json.loads(zlib.decompress(src))
        assert node['createdAt']==t and node['url']==url and node['title']==title
        if not (node.get('body') or '').strip(): missing_body+=1
        group=repos[repo]['group']
        keep=eligible(bot,cat)
        focused=keep and group in ('coding agents','editors') and bool(screen(title))
        status,reason=LABELS.get((repo,num),('?', 'Unreviewed')) if focused else ('','')
        rows.append(dict(repo=owner,kind=kind,num=num,t=t,author=author,bot=bot,category=cat,state=state,group=group,
            title=normalize(title),keep=keep,topics=themes(title) if keep else [],url=url,code=status,reason=reason))
    focus=[r for r in rows if r['code']]
    missed=[r['url'] for r in focus if r['code']=='?']
    if missed: print('New hits to review',missed)
    clean=[r for r in rows if r['keep']]
    activity=Counter(r['author'] for r in clean if r['author'])
    for r in rows:
        r['heavy']=bool(r['author'] and activity[r['author']]>=20)
    hit=[r for r in focus if r['code']=='D']
    distinct=[r for r in hit if not r['heavy'] and r['state']!='DUPLICATE']
    for meta in repos.values():
        records=[r for r in rows if r['repo']==meta['repository']]
        meta.update({k:v for k,v in scope(records).items() if k!='repositories'})
        meta.update(eligible=sum(r['keep'] for r in records),screened=sum(bool(r['code']) for r in records),
          direct=sum(r['code']=='D' for r in records),direct_accounts=count_users([r for r in records if r['code']=='D']))
    save('repositories.csv',list(repos.values()))
    save('review.csv',[dict(url=r['url'],created=r['t'],state=r['state'],judgement=r['code'],why=r['reason']) for r in focus])
    groups=[]
    for unit in ['all','agent+editor']+list(GROUPS.keys()):
        data=clean if unit=='all' else [r for r in clean if (r['group'] in ('coding agents','editors') if unit=='agent+editor' else r['group']==unit)]
        for cue in CUES:
            matches=[r for r in data if cue in r['topics']]
            groups.append(dict(group=unit,theme=cue,eligible=len(data),**scope(matches),lower_activity_posts=sum(not r['heavy'] for r in matches)))
    save('topics.csv',groups)
    # Compact, deterministic public extract. No body, title, account identifier,
    # prompt, reaction counts, snippets, or comment text is exported.
    b=io.StringIO()
    w=csv.writer(b,lineterminator='\n')
    w.writerow(['repo','type','number','created_utc','filter','themes','review','state'])
    for r in rows:
        w.writerow([r['repo'],r['kind'],r['num'],r['t'],'bot' if r['bot'] else 'category' if not r['keep'] else 'included',
           '|'.join(r['topics']),r['code'],r['state']])
    (OUT/'index.csv.gz').write_bytes(gzip.compress(b.getvalue().encode(),mtime=0))
    def meta(rows):
        return {**scope(rows),'time_min':min(r['t'] for r in rows),'time_max':max(r['t'] for r in rows)}
    checks={
      'start_inclusive':START,'end_exclusive':END,'requested_repositories':n,'completed_streams':jobs[1],'pages':jobs[2],
      'raw':meta(rows),'eligible':meta(clean),'missing_authors':sum(not r['author'] for r in rows),
      'missing_bodies':missing_body,'excluded_bot':sum(r['bot'] for r in rows),
      'excluded_category_nonbot':sum(not r['keep'] and not r['bot'] for r in rows),
      'show_and_tell_raw':sum(r['category']=='Show and tell' for r in rows),
      'dup_title_excess_within_repo_kind':len(rows)-len({(r['repo'],r['kind'],r['title']) for r in rows}),
      'channels':{k:scope([r for r in rows if r['kind']==k]) for k in ['issues','discussions']},
      'eligible_high_activity':scope([r for r in clean if r['heavy']]),
      'max_account_posts_eligible':max(activity.values()),
      'cohort':scope([r for r in clean if r['group'] in ('coding agents','editors')]),
      'reviewed':scope(focus),'decisions':dict(Counter(r['code'] for r in focus)),
      'direct':meta(hit),'direct_states':dict(Counter(r['state'] for r in hit)),
      'direct_without_duplicates':scope([r for r in hit if r['state']!='DUPLICATE']),
      'direct_lower_activity':scope([r for r in hit if not r['heavy']]),
      'direct_both_filters':scope(distinct),
      'direct_without_two_largest_agent_repos':scope([r for r in hit if r['repo'] not in ('anthropics/claude-code','openai/codex')]),
      'direct_by_ten_days':[scope([r for r in hit if i*10<=(datetime.fromisoformat(r['t'])-datetime.fromisoformat(START)).days<(i+1)*10]) for i in range(3)]
    }
    print(json.dumps(checks,ensure_ascii=False,indent=2))
    (OUT/'checks.json').write_text(json.dumps(checks,ensure_ascii=False,indent=2)+'\n')
if __name__=='__main__':main()
