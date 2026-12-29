from collect import connect,graphql,END
import csv,hashlib
def fetch():
 db=connect()
 selected={r['url'] for r in csv.DictReader(open("results/review.csv")) if r['judgement']=='D'}
 work=[t for t in db.execute("select url,repo,num,kind,author from threads order by repo,num") if t[0] in selected]
 results=[]
 for n in range(0,len(work),10):
    batch=work[n:n+10]
    query=[]
    for i,(url,repo,num,kind,owner) in enumerate(batch):
        user,project=repo.split('/')
        verb='discussion' if kind=='discussions' else 'issue'
        query.append(f'''q{i}:repository(owner:"{user}",name:"{project}"){{item:{verb}(number:{num}){{comments(first:50){{totalCount nodes{{author{{login __typename}} createdAt}}}}}}}}''')
    d=graphql('query{'+''.join(query)+'}')
    for i,(url,repo,num,kind,owner) in enumerate(batch):
        c=d['q'+str(i)]['item']['comments']
        assert c['totalCount']<=50
        simple=[]
        for msg in c['nodes']:
            a=msg.pop('author')
            if msg['createdAt']>=END:continue
            aid=hashlib.sha256(a['login'].casefold().encode()).hexdigest()[:20] if a else None
            simple.append(dict(agent=a['__typename']if a else 'Unknown',same=bool(aid and aid==owner),author=aid,**msg))
        results.append([url,simple])
 return results

def aggregate(results):
 counts=[['url','bot','same_account','other_user','unknown']]
 other=set()
 for url,messages in results:
    c=[0,0,0,0]
    for m in messages:
        if m['agent']=='Bot': c[0]+=1
        elif m['same']: c[1]+=1
        elif m['agent']=='User':
            c[2]+=1
            other.add(m['author'])
        else: c[3]+=1
    counts.append([url,*c])
 with open('results/replies.csv','w',encoding='utf-8',newline='') as out:
    csv.writer(out,lineterminator='\n').writerows(counts)
 print('Comments by type', [sum(c[i] for c in counts[1:]) for i in range(1,5)],
       'distinct other accounts',len(other))

if __name__=='__main__':aggregate(fetch())
