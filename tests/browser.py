"""Optional offline end-to-end checks. Install Playwright for Python and its browsers first."""
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
PAGE = (ROOT / 'docs/index.html').as_uri()
DEMO = ROOT / 'examples/rollout-demo.jsonl'
FOLDER = ROOT / 'examples/coast'
BASE = (FOLDER / 'scene.json').read_text()
TARGET = BASE.replace('false', 'true').replace('18', '320')

def button(page, key):
    return page.locator(f'button[data-act="{key}"]').first

def click(page, key):
    button(page, key).click(timeout=5000)

def downloaded(page, key):
    with page.expect_download(timeout=7000) as pending:
        click(page, key)
    file = pending.value
    data = file.path().read_bytes()
    assert data
    return data

def assert_zip(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        assert z.testzip() is None
        assert sorted(z.namelist()) == ['files/scene.json','review.json','undo.patch']
        assert z.read('files/scene.json').decode() == TARGET
        report = json.loads(z.read('review.json'))
        assert report['turn'] == 1 and report['source'] == 'Codex'
        assert report['files'][0]['action'] == 'edit'
        patch = z.read('undo.patch')
        assert b'+    "stars": 320' in patch
        with tempfile.TemporaryDirectory() as root:
            f = Path(root, 'scene.json')
            f.write_bytes(BASE.encode())
            with tempfile.TemporaryDirectory() as bundle:
                z.extractall(bundle)
                subprocess.run(['node',str(ROOT/'bin/keepmine.mjs'),'--verify',str(Path(bundle,'review.json'))],
                               cwd=root,check=True,capture_output=True)
                f.write_bytes((BASE+'changed').encode())
                mismatch=subprocess.run(['node',str(ROOT/'bin/keepmine.mjs'),'--verify',str(Path(bundle,'review.json'))],
                               cwd=root,capture_output=True)
                assert mismatch.returncode == 1 and b'Current file changed' in mismatch.stderr
                f.write_bytes(BASE.encode())
            subprocess.run(['git','init','-q'],cwd=root,check=True)
            for cmd in [['--check'],[]]:
                subprocess.run(['git','apply',*cmd,'-'],input=patch,cwd=root,check=True)
            assert f.read_bytes() == TARGET.encode()

def check(browser):
    page = browser.new_page(locale='en-US', viewport={'width': 1280, 'height': 720}, reduced_motion='reduce')
    page.set_default_timeout(5000)
    errors = []
    requests = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.on('console',lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('request',lambda request: requests.append(request.url) if request.url.startswith(('http:', 'https:')) else None)
    start = time.perf_counter()
    page.goto(PAGE)
    page.wait_for_selector('#scene')
    ready = time.perf_counter()
    assert button(page,'undo').bounding_box()['y'] + 45 <= 720
    assert page.locator('#scrub').input_value() == '28'
    click(page,'undo')
    assert page.locator('#scrub').input_value() == '0'
    end = time.perf_counter()
    print('Synthetic desktop run to scene %.0f ms / to click %.0f ms' % ((ready-start)*1000,(end-start)*1000),flush=True)
    click(page,'export')
    assert_zip(downloaded(page,'zip'))
    click(page,'close')
    click(page,'reset')
    click(page,'conflict')
    assert page.locator('.mini-edit:disabled').count() == 1
    click(page,'patch')
    text = page.locator('.demo-patch').inner_text()
    assert '"aurora": true' in text and '"stars": 320' not in text
    click(page,'block')
    assert button(page,'export').is_disabled()
    click(page,'inspect')
    assert button(page,'export').is_disabled()
    assert '88' in page.locator('.held-context').inner_text()
    click(page,'block')
    assert page.locator('.line-counts').inner_text().replace('\n','')=='+1−1'
    click(page,'export')
    with zipfile.ZipFile(io.BytesIO(downloaded(page,'zip'))) as z:
        result=json.loads(z.read('files/scene.json'))
        assert result['sky']['stars']==88 and result['sky']['aurora']
        assert 'excerpt' not in z.read('review.json').decode()
    click(page,'close')
    click(page,'home')
    click(page,'clear')
    click(page,'reset')
    click(page,'open')
    page.locator('#log').set_input_files(DEMO)
    page.wait_for_selector('#turns')
    assert button(page,'export').is_disabled()
    page.locator('#turns').select_option('0')
    page.locator('#current').set_input_files(FOLDER/'scene.json')
    page.wait_for_selector('.select-block.on')
    click(page,'block')
    assert page.locator('.select-block.on').count() == 1
    click(page,'bulk')
    assert page.locator('.select-block.on').count() == 2
    page.locator('[data-tab="result"]').click()
    assert page.locator('.patch.result').text_content() == TARGET
    click(page,'export')
    assert_zip(downloaded(page,'zip'))
    click(page,'close')
    click(page,'lang')
    assert page.locator('html').get_attribute('lang') == 'zh-CN'
    click(page,'home')
    click(page,'clear')
    click(page,'open')
    click(page,'three')
    click(page,'fillExample')
    click(page,'compareVersions')
    assert page.locator('main h1').inner_text()=='对比三个版本'
    assert '输入副本' in page.locator('.snapshots').inner_text()
    assert 'margin: 24px;' in page.locator('.code-row.later').inner_text()
    assert '8px;' not in page.locator('.block .patch').inner_text()
    assert '等号' in page.locator('.nearby-note').inner_text()
    click(page,'export')
    with zipfile.ZipFile(io.BytesIO(downloaded(page,'zip'))) as bundle:
        assert json.loads(bundle.read('review.json'))['files'][0]['blocks'][0]['nearby']
        assert bundle.read('files/theme.css') == b'.hero {\n  color: teal;\n  margin: 24px;\n}\n'
    click(page,'close')
    page.locator('[data-tab="result"]').click()
    assert 'color: teal;' in page.locator('.patch.result').text_content()
    assert 'margin: 24px;' in page.locator('.patch.result').text_content()
    click(page,'open')
    click(page,'paste')
    page.fill('#paste','{"not-a-log":true}')
    click(page,'readPaste')
    assert page.locator('#problem').is_visible()
    page.fill('#paste','--- a/test.html\n+++ b/test.html\n@@ -1,3 +1,3 @@\n hi\n-<script>bad()</script>\n+<img onerror="bad()">\n bye\n')
    click(page,'readPaste')
    assert page.locator('.block .patch img,.block .patch script').count() == 0
    assert page.locator('.block .patch').text_content().find('<script>') >= 0
    assert not requests, requests
    assert not errors, errors
    page.close()
    for locale in ['en-US','zh-CN']:
        p=browser.new_page(locale=locale, reduced_motion='reduce')
        p.on('pageerror',lambda exc:errors.append(str(exc)))
        p.goto(PAGE)
        for w,h in [(320,700),(375,812),(390,844),(430,932),(600,880),(768,1024),(820,740),(1024,768),(1366,768),(1536,864)]:
            p.set_viewport_size({'width':w,'height':h})
            assert p.evaluate('document.documentElement.scrollWidth') <= w, (locale,w)
            a = button(p,'undo').bounding_box()
            assert a['x']>=0 and a['x'] + a['width']<=w
            if w>=1001 or w<=430: assert a['y']+a['height'] <= h, (locale,w,a)
        p.set_viewport_size({'width':375,'height':812})
        click(p, 'open')
        click(p, 'sample')
        assert p.evaluate('document.documentElement.scrollWidth')<=375
        click(p, 'export')
        assert p.evaluate('document.querySelector("dialog").scrollWidth <= document.querySelector("dialog").clientWidth + 1')
        p.close()
    assert not errors,errors

def folder_check(browser):
    """Unreadable files and Codex add records must never produce removals."""
    p=browser.new_page(locale='en-US',reduced_motion='reduce')
    p.set_default_timeout(7000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto(PAGE+'#open')
    click(p,'paste')
    changes={
        'kept.txt':{'type':'update','unified_diff':'@@ -1 +1 @@\n-early\n+latest\n'},
        'large.txt':{'type':'delete','content':'older copy\n'},
        'bin.txt':{'type':'delete','content':'old\n'},
        'ambiguous.txt':{'type':'add','content':'identical\n'}
    }
    p.fill('#paste',json.dumps({'type':'event_msg','payload':{
        'type':'patch_apply_end','success':True,'changes':changes}}))
    click(p,'readPaste')
    with tempfile.TemporaryDirectory() as root:
        home=Path(root)
        (home/'kept.txt').write_bytes(b'latest\n')
        (home/'ambiguous.txt').write_bytes(b'identical\n')
        (home/'large.txt').write_bytes(b'q'*(2097152+1))
        (home/'bin.txt').write_bytes(b'\xff\xff')
        p.locator('#folder').set_input_files(home)
        p.wait_for_selector('[data-act=export]:enabled')
        for name in ['large.txt','bin.txt']:
            p.locator('.row-file',has_text=name).click()
            assert 'could not be read' in p.locator('.attach-note').inner_text()
            assert p.locator('button[data-act=missing]').count()==0
        p.locator('.row-file',has_text='ambiguous.txt').click()
        assert 'overwritten' in p.locator('.block-note').inner_text()
        assert p.locator('button[data-act=remove]').count()==0
        click(p,'export')
        with zipfile.ZipFile(io.BytesIO(downloaded(p,'zip'))) as z:
            assert set(z.namelist())=={'files/kept.txt','undo.patch','review.json'}
            assert z.read('files/kept.txt')==b'early\n'
            receipt=json.loads(z.read('review.json'))
            assert receipt['warnings']['fileRead']==2
            assert [entry['blocks'][0]['state'] for entry in receipt['files']]==[
                'selected','readFailed','readFailed','unverifiedAdd']
        click(p,'close')
        # The only applicable file becomes unreadable. A folder reload must
        # remove its previous in-memory copy and disable export.
        (home/'kept.txt').write_bytes(b'\x00')
        p.locator('#folder').set_input_files(home)
        p.wait_for_selector('[data-act=export]:disabled')
        p.locator('.row-file',has_text='kept.txt').click()
        assert 'could not be read' in p.locator('.attach-note').inner_text()
        (home/'kept.txt').write_bytes(b'latest\n')
        p.locator('#current').set_input_files(home/'kept.txt')
        p.wait_for_selector('[data-act=export]:enabled')
        assert p.locator('.select-block.on').count()==1
    p.close()
    assert not errors,errors

def recent_check(browser):
    """Pick a turn by path and request text. Ignore a different project with identical names."""
    with tempfile.TemporaryDirectory() as tmp:
        home=Path(tmp).resolve()
        project=home/'example'
        day=home/'.codex'/'sessions'/'2026'/'12'/'29'
        project.mkdir()
        day.mkdir(parents=True)
        for name in ['scene.json','notes.json']:
            (project/name).write_bytes(BASE.encode())
        for n in range(3):
            directory=project if n<2 else home/'example-other'
            rows=[json.loads(row) for row in DEMO.read_text().splitlines()]
            session=str(directory).replace(os.sep,'/')
            rows[0]['payload']['cwd']=session
            rows[2]['payload']['item']['content'][0]['text']=['Earlier handoff','Recent request','Unrelated project'][n]
            rows[3]['payload']['item']['changes']={session+'/'+name:next(iter(rows[3]['payload']['item']['changes'].values()))
                                                   for name in (['scene.json','notes.json'] if n!=1 else ['scene.json'])}
            log=day/('rollout-'+str(n)+'.jsonl')
            log.write_text('\n'.join(json.dumps(x) for x in rows[:5]))
            os.utime(log,(1700000010+n,1700000010+n))
        env={**os.environ,'HOME':str(home),'USERPROFILE':str(home),'CODEX_HOME':str(home/'.codex'),
             'CLAUDE_CONFIG_DIR':str(home/'.claude')}
        proc=subprocess.Popen(['node',str(ROOT/'bin/keepmine.mjs'),'--recent','--no-open'],cwd=project,env=env,
                              stdout=subprocess.PIPE,text=True)
        try:
            proc.stdout.readline()
            url=proc.stdout.readline().strip()
            page=browser.new_page(viewport={'width':375,'height':780},locale='en-US',reduced_motion='reduce')
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_default_timeout(7500)
            page.goto(url)
            page.wait_for_selector('#query')
            assert page.locator('button.match').count()==2
            assert 'Unrelated project' not in page.inner_text('#matches')
            assert page.evaluate('document.querySelector("dialog").scrollWidth<=document.querySelector("dialog").clientWidth+1')
            page.fill('#query','notes.json earlier')
            page.keyboard.press('Enter')
            assert page.locator('.row-file.chosen-file bdi').inner_text().strip()=='notes.json'
            assert page.locator('button.select-block.on').count()==2
            click(page,'block')
            assert page.locator('button.select-block.on').count()==1
            page.locator('#turns').evaluate('(s)=>s.blur()')
            page.keyboard.press('/')
            page.fill('#query','recent')
            page.keyboard.press('ArrowDown')
            page.keyboard.press('Enter')
            assert page.locator('.row-file').count()==1
            assert page.locator('button.select-block.on').count()==2
            click(page,'find')
            page.fill('#query','notes')
            click(page,'pick')
            assert page.locator('button.select-block.on').count()==1
            click(page,'export')
            with zipfile.ZipFile(io.BytesIO(downloaded(page,'zip'))) as z:
                assert z.read('files/scene.json').decode()==TARGET
                assert z.read('files/notes.json').decode()==BASE.replace('18','320')
                assert not any(word in z.read('review.json') for word in [b'handoff',b'Recent request',b'Unrelated project'])
            page.close()
            assert proc.wait(timeout=10)==0
            assert not errors,errors
        finally:
            if proc.poll() is None: proc.terminate()

def usage_check(browser):
    p=browser.new_page(viewport={'width':1280,'height':810},locale='en-US',reduced_motion='reduce')
    p.set_default_timeout(7500)
    network=[]
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) else None)
    p.goto(PAGE+'#usage')
    assert p.locator('.meter-row').count()==10
    assert '29,840' in p.locator('.usage-chart h2').inner_text()
    assert '82,032' in p.locator('.meter-event').inner_text()
    click(p,'saveUsage')
    demo=json.loads(downloaded(p,'usageJSON'))
    assert demo['example'] and len(demo['runs'])==2 and demo['runs'][0]['summary']['read']==143360
    click(p,'close')
    p.locator('[data-act=profile][data-n="1"]').click()
    assert '3,200' in p.locator('.usage-chart h2').inner_text()
    text=downloaded(p,'exampleLog').decode()
    assert len([l for l in text.splitlines() if json.loads(l).get('type')=='token_usage_record'])==10
    for w in [320,375,390,412,585,760,761,900,1180]:
        p.set_viewport_size({'width':w,'height':780})
        assert p.evaluate('document.documentElement.scrollWidth')<=w,(w,'usage')
    p.set_viewport_size({'width':1150,'height':830})
    with tempfile.TemporaryDirectory() as name:
        folder=Path(name)
        a=folder/'do-not-show-this-file-name.jsonl'
        b=folder/'unrelated-personal-name.jsonl'
        marker='SELFTEST_PRIVATE_7425'
        rows=[{'type':'session_meta','payload':{'cwd':marker,'cli_version':marker}},
              {'type':'event_msg','payload':{'type':'user_message','message':marker}},
              {'type':'response_item','payload':{'type':'function_call','call_id':'tool','name':marker,'arguments':marker}},
              {'type':'response_item','payload':{'type':'function_call_output','call_id':'tool','output':marker}},
              {'type':'event_msg','payload':{'type':'token_count','info':None,'rate_limits':{
                'limit_id':'codex','primary':{'used_percent':57,'window_minutes':300,'name':marker}}}}]
        for i in range(25):
            rows.append({'type':'token_usage_record','payload':{'response_id':marker+str(i),
              'model':marker,'usage':{'input_tokens':1000+i,'output_tokens':38,'cached_input_tokens':875}}})
        a.write_text('\n'.join(json.dumps(r) for r in rows))
        b.write_text(text)
        p.locator('#usage-input').set_input_files(a)
        p.wait_for_selector('[data-act=usageCompare]')
        assert marker not in p.content() and a.name not in p.content()
        assert '57%' in p.locator('.meter-window').inner_text()
        assert '25' in p.locator('.meter-side-head').inner_text()
        p.locator('.meter-row[aria-pressed=true]').focus()
        p.keyboard.press('Home')
        assert p.locator('.meter-row[aria-pressed=true]').get_attribute('data-n')=='0'
        p.keyboard.press('PageDown')
        p.keyboard.press('ArrowDown')
        assert p.locator('.meter-row[aria-pressed=true]').get_attribute('data-n')=='11'
        click(p,'peak')
        assert p.locator('.meter-row[aria-pressed=true]').get_attribute('data-n')=='24'
        p.locator('#usage-comparison').set_input_files(b)
        p.wait_for_selector('[data-act=profile][data-n="1"]')
        click(p,'saveUsage')
        data=downloaded(p,'usageJSON')
        assert all(m.encode() not in data for m in [marker,a.name,b.name,'windows'])
        expected=subprocess.check_output(['node',ROOT/'bin/keepmine.mjs','--usage','--session',a,'--compare',b,'--json'])
        assert json.loads(data)==json.loads(expected)
        assert not json.loads(data)['example']
        click(p,'close')
        invalid=folder/'invalid.jsonl'
        invalid.write_text('{"message":"No usage"}')
        p.locator('#usage-input').set_input_files(invalid)
        p.wait_for_selector('#meter-error:visible')
        assert 'previous view' in p.locator('#meter-error').inner_text()
        assert p.locator('button[data-act=profile]').count()==2
        click(p,'usageBack')
        p.wait_for_selector('#scene')
        click(p,'usage')
        assert p.locator('.meter-row').count()==10 and p.locator('.meter-window').count()==0 and '57%' not in p.inner_text('main')
        # A CLI launch must also omit source text and user-supplied labels.
        proc=subprocess.Popen(['node',ROOT/'bin/keepmine.mjs','--usage','--session',a,'--no-open'],
                              stdout=subprocess.PIPE,text=True)
        local=browser.new_page(locale='zh-CN',reduced_motion='reduce')
        try:
            proc.stdout.readline()
            url=proc.stdout.readline().strip()
            response=local.goto(url)
            assert marker.encode() not in response.body()
            assert a.name.encode() not in response.body()
            assert '第 25' in local.locator('.meter-side-head').inner_text()
            assert proc.wait(timeout=10)==0
        finally:
            if proc.poll() is None:proc.terminate()
            local.close()
    assert not network,network
    assert not errors,errors
    p.close()

def workspace_check(browser):
    p=browser.new_page(locale='en-US',viewport={'width':1280,'height':800},reduced_motion='reduce')
    p.set_default_timeout(6000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto(PAGE+'#workspace')
    p.wait_for_selector('#file-filter')
    assert p.locator('.row-file').count()==14
    assert '13 files' in p.locator('.desk-bottom').inner_text()
    p.locator('#file-sort').select_option('held')
    assert p.locator('.row-file bdi').first.inner_text()=='server/src/theme-13.ts'
    click(p,'nextFile')
    assert 'handpicked' in p.locator('.held-context').inner_text()
    p.locator('#file-filter').fill('INDEX.TS')
    assert p.locator('.row-file').count()==3
    assert '10 selected files hidden' in p.locator('.filtered').inner_text()
    click(p,'export')
    assert '10 selected files outside' in p.locator('dialog').inner_text()
    click(p,'close')
    p.locator('.row-file',has_text='server/src/index.ts').click()
    click(p,'onlyThis')
    assert '1 file' in p.locator('.desk-bottom').inner_text()
    assert p.locator('.line-counts').count()==1
    click(p,'export')
    with zipfile.ZipFile(io.BytesIO(downloaded(p,'zip'))) as z:
        assert set(z.namelist())=={'review.json','undo.patch','files/server/src/index.ts'}
        assert z.read('undo.patch').count(b'diff --git ')==1
        assert b'client/src/' not in z.read('undo.patch')
        assert b'handpicked' not in z.read('undo.patch')
        result=z.read('files/server/src/index.ts').decode()
        for token in ['spacing = 4','theme = "coast"','manual addition','staged change','local draft']:
            assert token in result
    click(p,'close')
    p.locator('#turns').select_option('1')
    assert '14 files' in p.locator('.desk-bottom').inner_text()
    p.locator('#turns').select_option('0')
    assert '1 file' in p.locator('.desk-bottom').inner_text()
    assert '3/14' in p.locator('.file-list-head').inner_text()
    click(p,'allFiles')
    p.locator('#file-sort').select_option('size')
    assert p.locator('.row-file bdi').first.inner_text()=='client/src/theme-3.ts'
    for w in [320,375,390,430,768,940,1200]:
        p.set_viewport_size({'width':w,'height':820})
        assert p.evaluate('document.documentElement.scrollWidth')<=w,(w,'workspace')
    click(p,'export')
    patch=downloaded(p,'savePatch')
    assert patch.count(b'diff --git ')==13
    assert b'theme-13.ts' not in patch
    assert b'handpicked' not in patch
    assert not errors,errors
    p.close()

def git_patch_check(browser):
    """Exercise native Git UTF-8 quoting, full index names, absent context and reload."""
    with tempfile.TemporaryDirectory() as directory:
        base=Path(directory)
        file=base/'中文 标题.txt'
        env={k:v for k,v in os.environ.items() if not k.upper().startswith('GIT_')}
        env.update(GIT_CONFIG_NOSYSTEM='1',GIT_ATTR_NOSYSTEM='1',
                   GIT_CONFIG_GLOBAL=str(base/'no-gitconfig'),LC_ALL='C')
        def git(*args):
            return subprocess.check_output(['git','-c','core.autocrlf=false','-c','core.quotePath=true',
                       '-c','core.attributesFile='+str(base/'none'),'-c','core.excludesFile='+str(base/'none'),
                       *args],cwd=base,env=env)
        git('init','-q','--template=')
        before='第一行\r\n保留换行\r\n'.encode()
        file.write_bytes(before)
        git('add','--all')
        file.write_bytes(b'')
        patch=base/'input.patch'
        patch.write_bytes(git('diff','--full-index','--no-color','--no-ext-diff'))
        p=browser.new_page(locale='en-US',viewport={'width':1024,'height':800},reduced_motion='reduce')
        p.set_default_timeout(6000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(PAGE+'#open')
        p.locator('#log').set_input_files(patch)
        p.wait_for_selector('#turns')
        assert p.locator('main h1').inner_text()=='Review a Git change'
        p.locator('#current').set_input_files(file)
        p.wait_for_selector('[data-act=export]:enabled')
        assert 'Both Git object IDs match' in p.locator('.snapshots').inner_text()
        click(p,'export')
        with zipfile.ZipFile(io.BytesIO(downloaded(p,'zip'))) as z:
            assert z.read('files/'+file.name)==before
            assert json.loads(z.read('review.json'))['files'][0]['gitObjects']=='matched'
        click(p,'close')
        file.write_bytes(b'a different file')
        p.locator('#current').set_input_files(file)
        p.wait_for_selector('[data-act=export]:disabled')
        assert 'Both versions in the diff' in p.locator('.context-base').inner_text()
        assert p.locator('.select-block.on').count()==0
        p.locator('[data-tab=result]').click()
        assert p.locator('.patch.result').inner_text()=='a different file'
        p.close()
        assert not errors,errors

def rewrite_check(browser):
    p=browser.new_page(locale='zh-CN',viewport={'width':390,'height':844},reduced_motion='reduce')
    p.set_default_timeout(7000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.goto(PAGE+'?lang=zh#rewrites')
    p.wait_for_selector('.block-note [data-act=pick]')
    assert p.locator('.select-block.on').count()==1
    assert 'color: gray' in p.locator('.block.blocked').inner_text()
    assert '查看第 3 轮' in p.locator('.block-note').inner_text()
    assert p.evaluate('document.documentElement.scrollWidth') <= 390
    click(p,'fileHistory')
    assert p.locator('.match').count()==3
    assert p.locator('.match[aria-current=true]').count()==1
    p.locator('#query').fill('teal')
    assert p.locator('.match').count()==1
    click(p,'close')
    click(p,'export')
    with zipfile.ZipFile(io.BytesIO(downloaded(p,'zip'))) as z:
        entry=json.loads(z.read('review.json'))['files'][0]
        assert entry['laterTurns']==[3,2] and entry['blocks'][0]['protectedBy']==3
        target=(ROOT/'examples/rewrites/theme.css').read_bytes().replace(b'radius: 0',b'radius: 12px')
        assert z.read('files/theme.css')==target
    click(p,'close')
    p.locator('.block-note [data-act=pick]').click()
    assert p.locator('#turns').input_value()=='2'
    click(p,'fileHistory')
    p.locator('#query').fill('square')
    p.locator('#query').press('Enter')
    assert p.locator('#turns').input_value()=='0'
    assert not errors,errors
    p.close()

def rescue_check(browser):
    import gzip
    p=browser.new_page(locale='en-US',viewport={'width':375,'height':810},reduced_motion='reduce')
    p.set_default_timeout(8000)
    errors=[];network=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.on('request',lambda req:network.append(req.url) if req.url.startswith('http') else None)
    p.goto(PAGE+'#rescue')
    p.wait_for_selector('.read-row')
    assert p.locator('.read-row').count()==6
    assert p.locator('.read-row .picked').count()==3
    for width in [320,375,391,440,720,768,885,1200]:
        p.set_viewport_size({'width':width,'height':820})
        assert p.evaluate('document.documentElement.scrollWidth')<=width
    click(p,'diagnosis')
    report=json.loads(downloaded(p,'readReport'))
    assert report['example'] and report['retained']==6
    assert [x['type'] for x in report['examples']]==['oversize','nul','malformed','unknown']
    assert 'ferry' not in str(report)
    click(p,'close')
    p.locator('[data-filter=request]').click()
    assert p.locator('.read-row').count()==3
    click(p,'readSelect')
    assert '4 messages selected' in p.locator('#read-bottom').inner_text()
    p.locator('#read-query').fill('midnight')
    assert p.locator('.read-row').count()==1
    assert 'midnight' in p.locator('#read-body mark').inner_text()
    assert '3 selected messages outside filter' in p.locator('#read-bottom').inner_text()
    click(p,'reviewText')
    private=downloaded(p,'readSave').decode()
    assert 'Keep the northern pier' in private and '23:59' in private
    assert 'The northern pier now' not in private
    click(p,'close')
    p.locator('#read-query').fill('')
    p.locator('[data-filter=all]').click()
    p.locator('.read-row').first.focus()
    p.keyboard.press('End')
    assert '23:59' in p.locator('#read-body').inner_text()
    click(p,'readToggle')
    assert p.locator('.read-row .picked').count()==3
    with tempfile.TemporaryDirectory() as temp:
        base=Path(temp)
        def message(text,role='user_message'):
            return json.dumps({'type':'event_msg','payload':{'type':role,'message':text}},ensure_ascii=False).encode()
        raw=message('Private fixture </pre><img src="https://example.invalid/bad">')+b'\n\x00\n\xff\n'+\
            b'{"type":"response_item","payload":{"output":"OMIT_THIS"}}\n'+message('末行沒有换行','agent_message')
        file=base/'private-file.jsonl'
        file.write_bytes(raw)
        p.locator('#rescue-input').set_input_files(file)
        p.wait_for_selector('.read-row[data-at="5"]')
        assert p.locator('#read-body img').count()==0
        assert '<img' in p.locator('#read-body').text_content()
        click(p,'diagnosis')
        detail=downloaded(p,'readReport')
        assert b'OMIT_THIS' not in detail and b'Private fixture' not in detail and b'private-file' not in detail
        assert json.loads(detail)['counts']['encoding']==1
        click(p,'close')
        click(p,'reviewText')
        text=downloaded(p,'readSave').decode()
        assert '末行沒有换行' in text and 'OMIT_THIS' not in text
        assert p.locator('#read-preview img').count()==0
        click(p,'close')
        if p.evaluate('typeof DecompressionStream !== "undefined"'):
            gz=base/'input.jsonl.gz'
            gz.write_bytes(gzip.compress(raw+b'\n'+message('second step')))
            p.locator('#rescue-input').set_input_files(gz)
            p.wait_for_selector('.read-row[data-at="6"]')
            assert p.locator('.read-row').count()==3
        zst=base/'input.jsonl.zst'
        zst.write_bytes(b'not a real compressed file')
        p.locator('#rescue-input').set_input_files(zst)
        p.wait_for_selector('dialog[open] .command')
        assert '--rescue --session' in p.locator('dialog .command').inner_text()
        click(p,'close')
        wrong=base/'garbled.jsonl'
        wrong.write_bytes(b'unsupported')
        before=p.locator('.read-row').count()
        p.locator('#rescue-input').set_input_files(wrong)
        p.wait_for_selector('#read-error:not([hidden])')
        assert p.locator('.read-row').count()==before
        assert file.read_bytes()==raw
        rows=base/'pages.jsonl'
        rows.write_bytes(b'\n'.join(message('Request '+str(n)) for n in range(141)))
        p.locator('#rescue-input').set_input_files(rows)
        p.wait_for_selector('.read-pages')
        assert p.locator('.read-row').count()==60
        p.locator('[data-page="1"]').click()
        assert 'Request 60' in p.locator('#read-body').inner_text()
        p.locator('#read-query').fill('Request 140')
        assert p.locator('.read-row').count()==1
        assert 'Request 140' in p.locator('#read-body').inner_text()
        click(p,'readBack')
        click(p,'open')
        p.locator('#log').set_input_files(rows)
        p.wait_for_selector('#read-instead')
        assert 'Request 140' not in p.locator('body').inner_text()
        assert p.locator('#read-body').count()==0
        click(p,'readInstead')
        p.wait_for_selector('.read-pages')
        assert 'Request 0' in p.locator('#read-body').text_content()
    click(p,'readBack')
    p.wait_for_selector('#scene')
    click(p,'rescue')
    assert p.locator('.read-row').count()==6
    assert not errors,errors
    assert not network,network
    p.close()

def rescue_cli_check(browser):
    proc=subprocess.Popen(['node','bin/keepmine.mjs','--rescue','--no-open'],cwd=ROOT,stdout=subprocess.PIPE,text=True)
    try:
        proc.stdout.readline()
        url=proc.stdout.readline().strip()
        assert re.fullmatch(r'http://127\.0\.0\.1:\d+/[a-f0-9]{48}',url)
        p=browser.new_page()
        p.goto(url)
        assert p.locator('.read-row').count()==6
        click(p,'diagnosis')
        data=json.loads(downloaded(p,'readReport'))
        assert data==json.loads(subprocess.check_output(['node','bin/keepmine.mjs','--rescue','--json'],cwd=ROOT))
        assert proc.wait(timeout=10)==0
        p.close()
    finally:
        if proc.poll() is None:proc.terminate()

def cli_check(browser):
    proc = subprocess.Popen(['node', 'bin/keepmine.mjs','--demo','--turn','1','--no-open'],cwd=ROOT,stdout=subprocess.PIPE,text=True)
    try:
        proc.stdout.readline()
        url = proc.stdout.readline().strip()
        assert re.fullmatch(r'http://127\.0\.0\.1:\d+/[a-f0-9]{48}',url)
        p=browser.new_page()
        p.goto(url)
        assert p.locator('.select-block.on').count()==2
        click(p,'export')
        assert_zip(downloaded(p,'zip'))
        p.close()
        assert proc.wait(timeout=10)==0
    finally:
        if proc.poll() is None: proc.terminate()

if __name__=='__main__':
    with sync_playwright() as playwright:
        for name in sys.argv[1:] or ['chromium']:
            options={}
            if name=='chromium' and os.environ.get('KM_CHROME'):
                options['executable_path']=os.environ['KM_CHROME']
            b=getattr(playwright,name).launch(**options)
            try:
                print(name,b.version,flush=True)
                check(b)
                folder_check(b)
                recent_check(b)
                usage_check(b)
                workspace_check(b)
                git_patch_check(b)
                rewrite_check(b)
                rescue_check(b)
                rescue_cli_check(b)
                cli_check(b)
                print('PASS',name,flush=True)
            finally:
                b.close()
