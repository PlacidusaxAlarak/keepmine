from collect import connect
from themes import eligible,normalize
import re
pattern=re.compile(r'\b(?:quota[\w-]*|usage|allowances?|bill(?:ing|ed)?|tokens?|context (?:panel|size|window|growth|breakdown|budget)|cache (?:hit|miss|write|read)\w*|tool (?:output|result)s?|rate[ -]limits?|[5-7][ -]hour|weekly (?:limit|reset)s?)\b|用量|额度|计费|消耗|上下文增长|限额|限流')
def observe():
    db=connect()
    q="""select t.repo,t.kind,t.num,t.author,t.state,t.title,t.bot,t.category,t.comments,t.reactions,t.votes,t.url,b.grp,t.t
        from threads t join batches b using(repo,kind) where b.grp in ('coding agents','editors')
        order by t.reactions desc,t.votes desc,t.comments desc,t.repo,t.num"""
    for r in db.execute(q):
        if eligible(r[6],r[7]) and pattern.search(normalize(r[5])):yield r
def selected(r):return r[9]>=5 or r[1]=='discussions'

# Exploratory labels for the frozen sample. Never silently assign a new URL.
LABELS = {
    'E': 'Explicit comparison of counters, tool payloads or log size',
    'V': 'Visibility, placement or inconsistency of a usage or context indicator',
    'Q': 'Allowance behavior, limits, eligibility or shared policy',
    'R': 'Routing or availability, requiring service-side evidence',
    'X': 'Other intent or lexical match'
}
REVIEW = {
    'openai/codex': {
        'E': '68137 67942 68496 69267 67536 67470 69605 d67362 d67329',
        'V': '67988 d70637',
        'Q': '68524 68541 68161 68770 67899 67784 68534 65954 69969 68583 69759 68973 68344 68617 69640 66813 69457 65809 d68090 d68533 d67432 d68946 d69675 d69998 d70184',
        'R': '69123 70228 70670 65794 70216 67455 66102',
        'X': '64838 64666'
    },
    'anthropics/claude-code': {
        'E':'116934 113511', 'V':'117467 116860 117146 116640', 'Q':'116550 116200','X':'113839'
    },
    'zed-industries/zed': {'V':'d67923','X':'d67756 d67722 d68287'},
    'cline/cline': {'Q':'d15935'},
    'anomalyco/opencode': {'X':'72255'}
}
def annotation():
    labels={}
    for repo,groups in REVIEW.items():
        for decision,items in groups.items():
            for item in items.split():
                key=repo,'discussions' if item.startswith('d') else 'issues',int(item.lstrip('d'))
                assert key not in labels
                labels[key]=decision
    return labels

def main():
    import csv
    from pathlib import Path
    rows=list(observe())
    chosen=[r for r in rows if selected(r)]
    labels=annotation()
    print('wide screen',len(rows),'review',len(chosen))
    keys={r[:3] for r in chosen}
    if set(labels)!=keys:
        raise ValueError(('Review changed, recheck labels',keys-set(labels),set(labels)-keys))
    dst=Path('results')
    dst.mkdir(exist_ok=True)
    with (dst/'usage-review.csv').open('w',encoding='utf-8',newline='') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow(['url','created','type','reactions','votes','comments','class','reason'])
        for row in chosen:
            label=labels[row[:3]]
            w.writerow([row[11],row[13],row[1],row[9],row[10],row[8],label,LABELS[label]])
    for label in LABELS:
        items=[r for r in chosen if labels[r[:3]]==label]
        print(label,len(items),'accounts',len({r[3] for r in items if r[3]}),
              'reactions',sum(r[9] for r in items),'votes',sum(r[10] for r in items),
              'discussions',sum(r[1]=='discussions' for r in items))
if __name__=='__main__': main()
