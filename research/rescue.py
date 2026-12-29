"""Follow-up to the 30-day session title screen. Run with a private corpus."""
from collect import connect
from themes import eligible, themes, normalize
import re,json,zlib
PORTABLE=re.compile(r'\b(?:export(?:ing|ed|s)?|handoffs?|context transfer|transfers?|jsonl|rollouts?|transcripts?|on disk|session files?|session data)\b|会话文件|记录文件|移交|导出|传输')
LOCAL=re.compile(r'\b(?:jsonl|rollout(?:s|[- .](?:file|json|log)s?)?|transcripts?|session files?|session (?:log|archive)s?|on[- ]disk|local session (?:data|storage|history)|still (?:exist|present|saved|available) (?:locally|in|on)|archived_sessions)\b|\.codex[/\\]sessions|\.claude[/\\]projects|本地会话文件|会话日志')
BLOB=re.compile(r'\b(?:jsonl|rollouts?)\b')
SYMPTOM=re.compile(r'\b(?:resum\w*|load\w*|truncat\w*|corrupt\w*|lost|missing|unreadable|hang\w*|freez\w*|crash\w*|too (?:large|long|big)|large|grows?|growth|oversiz\w*|gi?b|mi?b|bloat\w*|disk|recover\w*|unusable|unbounded|multi-?gb|disappear\w*)\b|[0-9] ?[mg]i?b\b|损坏|截断|丢失|恢复')
def screen():
    db=connect()
    sql="""select repo,kind,num,t,url,title,author,bot,category,comments,reactions,votes,src,state
         from threads join batches using(repo,kind)
         where grp in ('coding agents','editors') order by repo,kind,num"""
    for repo,kind,num,date,url,title,author,bot,category,comments,reactions,votes,src,state in db.execute(sql):
        if not eligible(bot,category):continue
        t=normalize(title)
        old='sessions'in themes(t)
        if not old and not (BLOB.search(t) and SYMPTOM.search(t)):continue
        body=json.loads(zlib.decompress(src)).get('body') or ''
        b=normalize(' '.join(body.split()))
        why=[]
        if old:
            if kind=='discussions':why.append('discussion')
            if reactions>=5:why.append('high')
            if PORTABLE.search(t):why.append('portability')
            if LOCAL.search(b):why.append('local')
        if BLOB.search(t) and SYMPTOM.search(t):why.append('size-or-error')
        yield dict(repo=repo,kind=kind,number=num,url=url,date=date,title=title,author=author,body=body,
                   comments=comments,reactions=reactions,votes=votes,state=state,original=old,why=why)

# One primary classification per URL from the frozen sample.
CLASS = {
    'L':'Local history inaccessible, incomplete, damaged or absent from the index',
    'H':'File size, record volume or repeated local history scans',
    'P':'Copying, exporting or preserving visible requirements in a handoff',
    'A':'Adjacent behavior in a client, service or workflow',
    'X':'Other intent, unavailable data or no relevant local evidence'
}
REVIEW = {
    'anomalyco/opencode': {
        'P': '70397 74059 75171',
        'L': '67163 67507 68871',
        'A': '67188 67372 67558 67616 68512 68756 70503 70542 70676 70959 71439 72178 72335 75047 75751 76338',
        'X': '71197 76138 76178 76873',
    },
    'anthropics/claude-code': {
        'P': '115250 118725',
        'L': '113089 113140 113215 114792 115023 115557 115571 116158 116549 116724 118290 118430 118482 118731 119210 120513 120911',
        'H': '114297 120352 120406',
        'A': '113127 113128 113174 113186 113245 113350 113364 113388 113876 113932 114125 114239 114703 115071 115203 115215 115243 115503 115521 115576 115610 115927 116120 116278 116293 116507 116826 116949 117017 117176 117394 117827 117887 117980 118236 118256 118288 118486 118512 119253 120080 120369 120415 120704 120769 120785 120834 120943 120978 121148',
        'X': '112997 113040 113297 113437 113567 113987 114089 114255 114362 114741 115412 115490 115491 115668 115737 116040 116335 116474 116571 116937 116970 117071 117236 117593 117839 117992 118191 118504 118866 118892 118940 119062 119665 119670 119890 120268 120747',
    },
    'cline/cline': {
        'L': 'd15996',
        'A': 'd15914 d16251 15911 16066',
        'X': '16181',
    },
    'google-gemini/gemini-cli': {
        'L': '30727',
        'A': '30670',
        'X': '30708 30828 30869',
    },
    'microsoft/vscode': {
        'L': '353931 355021',
        'A': '351588 351738 352457 352704',
        'X': '352337 354210 354617',
    },
    'openai/codex': {
        'P': '67443 69514',
        'L': '64578 64716 64742 65933 66183 66217 66704 67819 68823 69055 69185 70315',
        'H': '66642 67212 67470 67674 69192 69452 69637 70720',
        'A': 'd71097 64667 64968 65213 65471 65579 65594 65705 65928 66209 66425 66434 66556 66569 67134 67384 67498 67517 67880 68249 68445 68456 68791 68948 69006 69187 69276 69515 69594 69647 69928 70103 70287 70450 70962 71040 71310',
        'X': 'd71442 64838 64844 64901 65197 65258 65731 65893 65957 66044 66139 66187 66414 66466 66537 66570 66927 67081 67119 67351 67690 67694 67800 68278 68446 68640 69529 69609 69617 69701 70451 70677 70935 70971 71342 71437',
    },
    'zed-industries/zed': {
        'P': 'd67797',
        'L': '68089',
        'A': 'd67620',
        'X': 'd68202',
    },
}


def decisions():
    labels = {}
    for repo, groups in REVIEW.items():
        for label, identifiers in groups.items():
            for x in identifiers.split():
                key = repo, 'discussions' if x.startswith('d') else 'issues', int(x.lstrip('d'))
                if key in labels:
                    raise ValueError('Duplicate classification')
                labels[key] = label
    return labels


def main():
    from collections import Counter
    from pathlib import Path
    import csv
    db = connect()
    volume = Counter(author for author,bot,category in db.execute(
        "select author,bot,category from threads") if author and eligible(bot,category))
    candidates = list(screen())
    picked = [r for r in candidates if r['why']]
    labels = decisions()
    keys = {(r['repo'],r['kind'],r['number']) for r in picked}
    if len(keys)!=len(picked) or keys!=set(labels):
        raise ValueError('Candidates have changed. Revisit classification before using it.')
    print('Broad titles', sum(r['original'] for r in candidates))
    print('Selected', len(picked), 'outside initial rule', sum(not r['original'] for r in picked))
    print('Selection signals', dict(Counter(signal for r in picked for signal in r['why'])))
    print('Repositories',dict(Counter(r['repo'] for r in picked)))
    directory=Path('results')
    directory.mkdir(exist_ok=True)
    with (directory/'rescue-review.csv').open('w',encoding='utf-8',newline='') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow(['url','created','type','state','reactions','votes','comments','broad_title','signals','class','reason'])
        for r in picked:
            label=labels[r['repo'],r['kind'],r['number']]
            r['label']=label
            w.writerow([r['url'],r['date'],r['kind'],r['state'],r['reactions'],r['votes'],r['comments'],
                        int(r['original']),'|'.join(r['why']),label,CLASS[label]])
    for label in ['L','H','P','A','X','PLH','PLHAX','sensitivity']:
        if label=='sensitivity':
            cases=[r for r in picked if r['label'] in 'PLH' and r['state']!='DUPLICATE' and
                   r['author'] and volume[r['author']]<20]
        else:
            cases=[r for r in picked if r['label'] in label]
        print(label,len(cases),'accounts',len({r['author']for r in cases if r['author']}),
              'projects',len({r['repo']for r in cases}),'discussions',sum(r['kind']=='discussions' for r in cases),
              'comments',sum(r['comments']for r in cases),'reactions',sum(r['reactions']for r in cases),
              'votes',sum(r['votes']for r in cases),'states',dict(Counter(r['state'] for r in cases)))


if __name__=='__main__':
    main()
