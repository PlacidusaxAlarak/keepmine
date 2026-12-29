"""Restore only the text inputs named in the frozen, public benchmark.

Use GitHub CLI with public read access. The private cache must stay outside
the checkout. No sampled file is run, imported, built or tracked by KeepMine.
"""
import base64
import collections
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import time

HERE=Path(__file__).resolve().parent
REPOS={
    'openai/codex','anomalyco/opencode','google-gemini/gemini-cli',
    'microsoft/vscode','zed-industries/zed','vitejs/vite','cli/cli',
    'docker/compose','pnpm/pnpm','immich-app/immich','neovim/neovim','vercel/next.js'
}
MAX=256*1024

def inputs():
    objects=collections.defaultdict(set)
    for name,fields in [('field-pairs',['original','result']),('field-holdout',['original','result']),('chains',['a','b','c'])]:
        path=HERE/'results'/(name+'.json')
        for row in json.loads(path.read_text(encoding='utf-8')):
            if row['status']!='included':continue
            if row['repo'] not in REPOS:raise ValueError('Unknown repository')
            for field in fields:
                oid=row[field]
                if not re.fullmatch('[a-f0-9]{40}',oid):raise ValueError('Invalid blob name')
                objects[row['repo']].add(oid)
    return objects

def matches(data,oid):
    if len(data)>MAX or b'\0' in data:return False
    data.decode('utf-8',errors='strict')
    header=b'blob '+str(len(data)).encode('ascii')+b'\0'
    return hashlib.sha1(header+data,usedforsecurity=False).hexdigest()==oid

def gh(args):
    # Keep verified batches if a long replay is interrupted. Never retry an
    # authorization failure or a rate limit. All requests here are reads.
    for attempt in range(3):
        try:
            info=subprocess.run(['gh','api',*args],capture_output=True,timeout=65)
            if info.returncode==0:
                return json.loads(info.stdout)
            error=info.stderr.decode('utf-8','replace')
            if not re.search(r'\bEOF\b|timed out|timeout|connection reset|HTTP 50[0234]',error,re.I):
                raise SystemExit('GitHub request failed. Check gh access and rate limits, then rerun.')
        except (subprocess.TimeoutExpired,json.JSONDecodeError):
            pass
        if attempt<2:
            time.sleep(2**attempt)
    raise SystemExit('GitHub read interrupted. Rerun to continue with the verified cache.')

def fetch_batch(repo,oids,dest):
    owner,name=repo.split('/')
    parts=[f'r{i}:object(oid:"{oid}")'+'{... on Blob{oid byteSize isBinary isTruncated text}}'
           for i,oid in enumerate(oids)]
    query='query{repository(owner:"'+owner+'", name:"'+name+'"){'+''.join(parts)+'}}'
    records=gh(['graphql','-f','query='+query])['data']['repository']
    for idx,oid in enumerate(oids):
        rec=records['r'+str(idx)]
        if not rec or rec.get('oid')!=oid or rec.get('byteSize',MAX+1)>MAX:
            raise ValueError('Missing or oversized object '+oid)
        data=(rec.get('text') or '').encode('utf-8')
        if not matches(data,oid):
            # Some GitHub text fields are normalized. Verify exact raw bytes.
            obj=gh([f'repos/{repo}/git/blobs/{oid}'])
            if obj['encoding']!='base64' or obj['size']>MAX:raise ValueError('Unusable object '+oid)
            data=base64.b64decode(obj['content'])
        if not matches(data,oid):raise ValueError('Object content differs '+oid)
        with (dest/(oid+'.bin')).open('xb') as file:file.write(data)

def main():
    if len(sys.argv)!=2:raise SystemExit('Pass an external, private cache directory.')
    dest=Path(sys.argv[1]).resolve()
    if dest.is_relative_to(HERE.parent):raise SystemExit('Place cache outside the code checkout.')
    dest.mkdir(parents=True,exist_ok=True,mode=0o700)
    for repo,identifiers in inputs().items():
        missing=[]
        for oid in sorted(identifiers):
            file=dest/(oid+'.bin')
            if file.is_symlink():raise ValueError('Use a regular cache')
            if not file.exists():missing.append(oid)
            elif file.stat().st_size>MAX or not matches(file.read_bytes(),oid):
                raise ValueError('Existing cache file failed verification '+oid)
        for idx in range(0,len(missing),8):
            fetch_batch(repo,missing[idx:idx+8],dest)
        print(repo,len(identifiers),'verified',flush=True)
if __name__=='__main__':main()
