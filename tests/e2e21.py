import subprocess, os, time, json, shutil, re, urllib.request, sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from playwright.sync_api import sync_playwright
# 1.8.3: the version checker. A stand-in for GitHub's "latest release" answer; the PC window and the phone screens
# show the version, say at start when a newer one is out, and Update opens the download page (nothing is installed).
ROOT='/tmp/e2e21'; shutil.rmtree(ROOT, ignore_errors=True); os.makedirs(ROOT+'/data'); os.makedirs(ROOT+'/src')
CUR=json.load(open('package.json'))['version']; REL={'tag':'v9.9.9','up':True}; hits=[0]
class GH(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_GET(self):
        hits[0]+=1
        if not REL['up']: self.send_response(503); self.end_headers(); return
        b=json.dumps({'tag_name':REL['tag'],'html_url':'https://github.com/Sezekai/collection-sorter/releases/tag/'+REL['tag'],'published_at':'2026-12-15T10:00:00Z',
          'assets':[{'name':'CollectionSorter-%s-win-x64.zip'%REL['tag'],'browser_download_url':'https://x/zip','size':216000000},{'name':'CollectionSorter-%s-android.apk'%REL['tag'],'browser_download_url':'https://x/apk','size':1000000}]}).encode()
        self.send_response(200); self.send_header('content-type','application/json'); self.end_headers(); self.wfile.write(b)
gh=HTTPServer(('127.0.0.1',0),GH); threading.Thread(target=gh.serve_forever,daemon=True).start()
PPORT=47926
env=dict(os.environ, CS_DATA=ROOT+'/data', CS_TOKEN='t', CS_ROOT=ROOT+'/root', CS_FAKE_BIN=ROOT+'/bin', CS_UPDATE_API='http://127.0.0.1:%d/latest'%gh.server_port)
p=subprocess.Popen(['node','tests/fake-shell.js'],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
for l in p.stdout:
    m=re.match(r'ENGINE_PORT=(\d+)',l)
    if m: port=int(m.group(1)); break
threading.Thread(target=lambda: [None for x in p.stdout], daemon=True).start()
base=f'http://127.0.0.1:{port}'; L=f'http://127.0.0.1:{PPORT}'
def req(url,body=None,h={}):
    r=urllib.request.Request(url,data=json.dumps(body).encode() if body is not None else None,headers={'content-type':'application/json',**h})
    try: x=urllib.request.urlopen(r); return x.status, json.loads(x.read() or b'{}')
    except urllib.error.HTTPError as e: return e.code, {}
def api(path,body=None): return req(base+'/api'+path,body,{'x-token':'t'})[1]
ok=True
def check(n,c,i=''):
    global ok; ok&=bool(c); print('PASS' if c else 'FAIL',n,'' if c else i); sys.stdout.flush()
try:
    v=api('/version'); check('the engine knows its version and the newest one', v['current']==CUR and v['latest']=='9.9.9' and v['update'] and v['apk'] and v['zip'] and v['page'].endswith('v9.9.9'), v)
    n=hits[0]; api('/version'); check('it does not ask GitHub every time (kept an hour)', hits[0]==n)
    api('/version?force=1'); check('"Check now" asks again', hits[0]==n+1)
    check('the state carries the version', api('/state').get('appVersion')==CUR)
    api('/phone/settings',{'enabled':True,'port':PPORT}); c=api('/phone/code',{}); key=req(L+'/phone/pair',{'code':c['code'],'name':'V3'})[1]['key']
    check('a paired phone can ask too', req(L+'/api/version',h={'x-device':key})[1].get('latest')=='9.9.9')
    with sync_playwright() as pw:
        b=pw.chromium.launch(); errs=[]
        ctx=b.new_context(viewport={'width':1500,'height':950}); pc=ctx.new_page(); pc.on('pageerror',lambda e: errs.append(str(e)))
        opened=[]; ctx.on('page',lambda x: opened.append(x))
        pc.goto(base+'/?t=t#review'); pc.wait_for_timeout(4000)
        check('PC: the version is shown in the menu', pc.evaluate("document.querySelector('#navver').textContent").startswith('v'+CUR))
        check('PC: at start it says an update is out', pc.locator('#updbar').is_visible() and '9.9.9' in pc.locator('#updbar').inner_text())
        pc.click('#upd_go'); pc.wait_for_timeout(500); pc.click('#u_page'); pc.wait_for_timeout(800)   # 1.9: a copy that can't update itself (no app-info.json here) offers the download page
        check('PC: Update opens the download page', any('releases/latest' in x.url or 'v9.9.9' in x.url for x in opened), [x.url for x in opened])
        for x in opened: x.close()
        pc.click('#upd_x'); pc.wait_for_timeout(300); check('PC: "not now" hides it', pc.locator('#updbar').count()==0)
        pc.reload(); pc.wait_for_timeout(4000); check('…and it stays hidden for that version', pc.locator('#updbar').count()==0)
        pc.goto(base+'/?t=t#settings/updates'); pc.wait_for_timeout(2500)
        t=pc.locator('.vercard').inner_text(); check('PC: Settings → Version & updates shows both versions', CUR in t and '9.9.9' in t and 'update available' in t, t[:300])
        check('…with Update, Check now and the download page', pc.locator('#vu_go').count()==1 and pc.locator('#vu_check').count()==1 and pc.locator('#vu_page').count()==1)
        pc.screenshot(path='/tmp/e2e21-pc.png')
        REL['tag']='v'+CUR; pc.click('#vu_check'); pc.wait_for_timeout(1500)
        t=pc.locator('.vercard').inner_text(); check('PC: up to date after Check now', 'newest version' in t and pc.locator('#vu_go').count()==0, t[:300])
        REL['tag']='v9.9.10'; pc.evaluate("localStorage.clear()"); api('/version?force=1'); pc.goto(base+'/?t=t#review'); pc.reload(); pc.wait_for_timeout(4000)
        check('PC: a newer version than the one dismissed shows again', pc.locator('#updbar').is_visible() and '9.9.10' in pc.locator('#updbar').inner_text())
        REL['up']=False; api('/version?force=1'); pc.goto(base+'/?t=t#settings/updates'); pc.wait_for_timeout(2500)
        check('PC: offline / GitHub down is said plainly', 'Could not check' in pc.locator('.vercard').inner_text())
        REL['up']=True
        # ---- phone: an old app (no appVersion), then a new one ----
        def phone(appv):
            c2=b.new_context(viewport={'width':412,'height':915},is_mobile=True,has_touch=True,device_scale_factor=2)
            c2.add_cookies([{'name':'csd','value':key,'url':L}])
            js="window.__open=[];window.CSPhone={haptic(){},setBars(){},immersive(){},openUrl(u){window.__open.push(u)}"+(",appVersion(){return '%s'}"%appv if appv else '')+"};"
            c2.add_init_script(js); g=c2.new_page(); g.on('pageerror',lambda e: errs.append('phone: '+str(e))); return g
        REL['tag']='v'+CUR; api('/version?force=1')
        g=phone(None); g.goto(L+'/m.html#review'); g.wait_for_timeout(4500)
        check('phone: an old phone app (before the checker) is told to update even when the PC is new', g.locator('#updbar').is_visible() and 'phone app' in g.locator('#updbar').inner_text(), g.locator('#updbar').count())
        g.click('#upd_go'); g.wait_for_timeout(300); g.click('#u_page'); g.wait_for_timeout(300); check('phone: Update hands the download page to the phone\'s browser', 'releases' in (g.evaluate('window.__open') or [''])[0])
        g.screenshot(path='/tmp/e2e21-phone.png'); g.context.close()
        g=phone(CUR); g.goto(L+'/m.html#review'); g.wait_for_timeout(4500)
        check('phone: nothing shown when both are up to date', g.locator('#updbar').count()==0)
        g.click('#mt_menu'); g.wait_for_timeout(600); t=g.locator('#navver').inner_text()
        check('phone: the menu shows the PC and phone versions', ('PC v'+CUR) in t and ('phone v'+CUR) in t, t)
        g.locator('#navver').click(); g.wait_for_timeout(2000)
        t=g.locator('.vercard').inner_text(); check('phone: Settings → Version & updates lists both apps', 'This PC app' in t and 'This phone app' in t, t[:300])
        g.screenshot(path='/tmp/e2e21-phone2.png')
        check('no page errors', not errs, errs)
        b.close()
finally:
    p.terminate()
print('ALL OK' if ok else 'SOME FAILED')
