import subprocess, os, time, json, shutil, re, urllib.request, sys, threading, hashlib, io, zipfile, signal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright
# 1.9: updates from inside the app (app-standards updates/UPDATES.md). A stand-in for GitHub serves a release whose
# zip holds Collection Sorter\App\ with app-info.json; the engine downloads it as a job (status bar, Stop), checks
# size + SHA-256 + app-info.json, unpacks it to ..\.update\App, and Restart now / When I quit ask the window process
# to install. Windows PowerShell is a stand-in here (tests/fake-powershell.sh: unzip, and write down the install).
ROOT='/tmp/e2e22'; shutil.rmtree(ROOT, ignore_errors=True); os.makedirs(ROOT+'/data')
INST=ROOT+'/inst/Collection Sorter'; APP=INST+'/App'; os.makedirs(APP)
def info(v): return json.dumps({'schema':1,'id':'collection-sorter','name':'Collection Sorter','version':v,'repo':'Sezekai/collection-sorter','exe':'Collection Sorter.exe','quitArg':'--quit','windowsAsset':'-windows.zip','processNames':[]})
open(APP+'/app-info.json','w').write(info('1.0.0')); open(APP+'/Collection Sorter.exe','w').write('old')
NEW='9.9.9'
def make_zip(v, with_info=True):
    b=io.BytesIO(); z=zipfile.ZipFile(b,'w',zipfile.ZIP_STORED)
    if with_info: z.writestr('Collection Sorter/App/app-info.json', info(v))
    z.writestr('Collection Sorter/App/Collection Sorter.exe','new'); z.writestr('Collection Sorter/App/apply-update.ps1','# script')
    z.writestr('Collection Sorter/App/resources/big.bin', os.urandom(3_000_000)); z.close(); return b.getvalue()
ZIP=make_zip(NEW); SRV={'zip':ZIP,'digest':'sha256:'+hashlib.sha256(ZIP).hexdigest(),'delay':0.03,'tag':'v'+NEW}
class GH(BaseHTTPRequestHandler):
    def log_message(self,*a): pass
    def do_GET(self):
        if self.path.startswith('/release'):
            b=json.dumps({'tag_name':SRV['tag'],'html_url':'https://github.com/Sezekai/collection-sorter/releases/tag/'+SRV['tag'],'published_at':'2026-12-24T10:00:00Z',
              'body':'**This is the last version you need to install by hand.**\n\n- Updates from inside the app\n- The phone updates itself',
              'assets':[{'name':'CollectionSorter-%s-windows.zip'%SRV['tag'],'browser_download_url':'http://127.0.0.1:%d/zip'%gh.server_port,'size':len(SRV['zip']),'digest':SRV['digest']},
                        {'name':'CollectionSorter-%s-android.apk'%SRV['tag'],'browser_download_url':'https://example.invalid/apk','size':1234567,'digest':'sha256:'+'ab'*32}]}).encode()
            self.send_response(200); self.send_header('content-type','application/json'); self.end_headers(); self.wfile.write(b); return
        if self.path=='/zip':
            self.send_response(302); self.send_header('location','/zipfile'); self.end_headers(); return   # GitHub redirects too
        if self.path=='/zipfile':
            d=SRV['zip']; self.send_response(200); self.send_header('content-length',str(len(d))); self.end_headers()
            try:
                for i in range(0,len(d),65536): self.wfile.write(d[i:i+65536]); time.sleep(SRV['delay'])
            except Exception: pass
            return
        self.send_response(404); self.end_headers()
gh=ThreadingHTTPServer(('127.0.0.1',0),GH); threading.Thread(target=gh.serve_forever,daemon=True).start()
INSTALL=ROOT+'/install.json'; PSLOG=ROOT+'/ps.txt'; FAILFLAG=ROOT+'/fail-install'
def start(ver, extra={}):
    env=dict(os.environ, CS_DATA=ROOT+'/data', CS_TOKEN='t', CS_ROOT=ROOT+'/root', CS_FAKE_BIN=ROOT+'/bin', CS_UPDATE_API='http://127.0.0.1:%d/release'%gh.server_port,
             CS_PRETEND_VERSION=ver, CS_APP_FOLDER=APP, CS_APP_EXE='Collection Sorter.exe', APP_UPDATER_POWERSHELL=os.path.abspath('tests/fake-powershell.sh'),
             FAKE_PS_LOG=PSLOG, CS_FAKE_INSTALL=INSTALL, CS_FAKE_INSTALL_FAIL=FAILFLAG); env.update(extra)
    p=subprocess.Popen(['node','tests/fake-shell.js'],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    for l in p.stdout:
        m=re.match(r'ENGINE_PORT=(\d+)',l)
        if m: port=int(m.group(1)); break
    threading.Thread(target=lambda: [None for x in p.stdout], daemon=True).start()
    return p, f'http://127.0.0.1:{port}'
def req(url,body=None):
    r=urllib.request.Request(url,data=json.dumps(body).encode() if body is not None else None,headers={'content-type':'application/json','x-token':'t'})
    try: x=urllib.request.urlopen(r); return x.status, json.loads(x.read() or b'{}')
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'{}')
ok=True
def check(n,c,i=''):
    global ok; ok&=bool(c); print('PASS' if c else 'FAIL',n,'' if c else i); sys.stdout.flush()
def wait_state(base, want, t=30):
    for _ in range(t*5):
        s=req(base+'/api/version')[1]
        if s['state'] in want: return s
        time.sleep(0.2)
    return s
p,base=start('1.0.0')
try:
    api=lambda path,body=None: req(base+'/api'+path,body)[1]
    v=api('/version?force=1')
    check('the engine sees the newer release and can update this copy', v['update'] and v['latest']==NEW and v['canUpdate'] is None and v['zip']['sha256'] and 'last version' in v['notes'], v)
    with sync_playwright() as pw:
        b=pw.chromium.launch(); errs=[]
        pc=b.new_page(viewport={'width':1500,'height':950}); pc.on('pageerror',lambda e: errs.append(str(e)))
        pc.goto(base+'/?t=t#review'); pc.wait_for_timeout(4000)
        check('PC: a message at start', pc.locator('#updbar').is_visible() and NEW in pc.locator('#updbar').inner_text())
        check('PC: a chip in the status bar', pc.locator('#sb_upd').count()==1 and NEW in pc.locator('#sb_upd').inner_text())
        pc.click('#upd_go'); pc.wait_for_timeout(500); t=pc.locator('#modal').inner_text()
        check('PC: Update asks first, with the size and what\'s new', 'Download' in t and 'MB' in t and 'last version you need' in t, t[:400])
        SRV['delay']=0.05
        pc.click('#u_yes'); pc.wait_for_timeout(1800)
        sb=pc.locator('#statusbar').inner_text()
        check('PC: the download runs as a job in the status bar (MB, %, time)', 'Collection Sorter '+NEW in sb and 'MB' in sb and 'elapsed' in sb, sb)
        check('PC: with Stop', pc.locator('#sb_stop').count()==1)
        pc.goto(base+'/?t=t#settings/about'); pc.wait_for_timeout(1200)
        t=pc.locator('.vercard').inner_text()
        check('PC: About shows the progress with %, MB, time left and Stop', ('%' in t and 'MB' in t and 'elapsed' in t and pc.locator('#vu_stop').count()==1) or 'Restart now' in t, t[:500])
        pc.screenshot(path='/tmp/e2e22-about-dl.png')
        s=wait_state(base,['ready','idle'])
        check('the download is checked and ready', s['state']=='ready' and s['readyVersion']==NEW, s)
        staged=INST+'/.update/App/app-info.json'
        check('it is unpacked beside the App folder (.update\\App), the App folder untouched', os.path.exists(staged) and json.load(open(staged))['version']==NEW and open(APP+'/Collection Sorter.exe').read()=='old')
        pc.wait_for_timeout(1500); t=pc.locator('#modal').inner_text() if pc.locator('#modal').is_visible() else ''
        check('PC: Restart now / When I quit is offered', 'Restart now' in t and 'When I quit' in t, t[:300])
        pc.screenshot(path='/tmp/e2e22-ready.png')
        pc.click('#u_later'); pc.wait_for_timeout(800)
        m=json.load(open(INSTALL)) if os.path.exists(INSTALL) else {}
        check('When I quit: the window process is told to install when the app quits', m.get('when')=='quit' and m.get('version')==NEW, m)
        os.remove(INSTALL)
        pc.goto(base+'/?t=t#review'); pc.reload(); pc.wait_for_timeout(2500); pc.goto(base+'/?t=t#settings/about'); pc.wait_for_timeout(1500)
        check('PC: the chip says the update is ready', 'ready' in pc.locator('#sb_upd').inner_text())
        open(FAILFLAG,'w').write('1')   # kit 1.2: if the install can't start, say why and stay open
        pc.click('#vu_now'); pc.wait_for_timeout(400); pc.click('#u_now'); pc.wait_for_timeout(1200)
        t=pc.locator('#toasts').inner_text() if pc.locator('#toasts').count() else pc.inner_text('body')
        s=req(base+'/api/version')[1]
        check('a failed install start is shown and the update stays ready', 'apply-update.ps1 was not found' in t and 'stays open' in t and s['state']=='ready', (t[-300:], s['state']))
        os.remove(FAILFLAG); os.remove(INSTALL)
        pc.goto(base+'/?t=t#review'); pc.wait_for_timeout(300); pc.goto(base+'/?t=t#settings/about'); pc.wait_for_timeout(1500)
        pc.click('#vu_now'); pc.wait_for_timeout(400); pc.click('#u_now'); pc.wait_for_timeout(1200)
        m=json.load(open(INSTALL)) if os.path.exists(INSTALL) else {}
        check('Restart now: the window process is told to install now', m.get('when')=='now' and m.get('version')==NEW, m)
        check('PC: it says it is updating', 'Updating to' in pc.locator('#modal').inner_text())
        # a damaged download is refused, nothing changes
        SRV['digest']='sha256:'+'0'*64; SRV['delay']=0
        r=api('/update/download',{}); s=wait_state(base,['idle','ready'])
        check('a download that doesn\'t match GitHub\'s fingerprint is refused', s['state']=='idle' and 'fingerprint' in s['updateError'] and 'Nothing was changed' in s['updateError'], s)
        check('…and the App folder is untouched', open(APP+'/Collection Sorter.exe').read()=='old')
        # a release without app-info.json is refused
        SRV['zip']=make_zip(NEW, with_info=False); SRV['digest']='sha256:'+hashlib.sha256(SRV['zip']).hexdigest()
        api('/update/download',{}); s=wait_state(base,['idle','ready'])
        check('a download without app-info.json is refused', s['state']=='idle' and 'app-info.json' in s['updateError'], s.get('updateError'))
        SRV['zip']=ZIP; SRV['digest']='sha256:'+hashlib.sha256(ZIP).hexdigest()
        # Stop
        SRV['delay']=0.2; api('/update/download',{}); time.sleep(1.5); api('/job',{'action':'cancel'}); s=wait_state(base,['idle','ready'])
        check('Stop stops the download and changes nothing', s['state']=='idle' and not s['updateError'], s)
        SRV['delay']=0
        # ---- the phone app: its own APK (MainActivity.kt is a stand-in here) ----
        c2=b.new_context(viewport={'width':412,'height':915},is_mobile=True,has_touch=True)
        c2.add_init_script("window.__apk=[];window.__inst=0;window.CSPhone={haptic(){},setBars(){},immersive(){},openUrl(u){},appVersion(){return '1.0.0'},"
                           "apkDownload(u,s,h,v){window.__apk.push([u,s,h,v])},apkCancel(){window.__cancel=1},apkInstall(){window.__inst++;return window.__inst===1?'permission':'ok'}};")
        g=c2.new_page(); g.on('pageerror',lambda e: errs.append('phone: '+str(e)))
        g.goto(base+'/m.html?t=t#settings/about'); g.wait_for_timeout(3500)
        t=g.locator('.vercard').inner_text()
        check('phone: About lists both apps', 'This PC app' in t and 'This phone app' in t and g.locator('#vu_phone').count()==1, t[:300])
        g.click('#vu_phone'); g.wait_for_timeout(400); t=g.locator('#modal').inner_text()
        check('phone: asks first, with the APK size', 'Download' in t and '1.2 MB' in t, t[:300])
        g.click('#u_yes'); g.wait_for_timeout(300)
        a=g.evaluate('window.__apk')
        check('phone: the APK, its size and GitHub\'s fingerprint go to the phone app', a and a[0][1]==1234567 and a[0][2]=='ab'*32 and a[0][3]==NEW, a)
        g.evaluate("apkProgress(JSON.stringify({state:'downloading',got:600000,total:1234567,elapsedMs:4000,bytesPerSec:150000,leftMs:4200}))"); g.wait_for_timeout(200)
        t=g.locator('#modal').inner_text()
        check('phone: progress with %, MB, speed, time taken and left, and Stop', '48%' in t and 'MB' in t and 'MB/s' in t and 'elapsed' in t and 'left' in t and g.locator('#apk_stop').count()==1, t)
        g.screenshot(path='/tmp/e2e22-phone-dl.png')
        g.click('#apk_stop'); check('phone: Stop reaches the phone app', g.evaluate('window.__cancel')==1)
        g.evaluate("apkProgress(JSON.stringify({state:'ready',got:1234567,total:1234567}))"); g.wait_for_timeout(200)
        g.click('#apk_install'); g.wait_for_timeout(200)
        check('phone: the first time, it says to allow installing from this app', 'Allow from this source' in g.locator('#modal').inner_text())
        g.click('#apk_install'); g.wait_for_timeout(200)
        check('phone: then Install opens Android\'s installer', g.evaluate('window.__inst')==2 and not g.locator('#modal').is_visible())
        check('no page errors', not errs, errs)
        b.close()
    # a release whose Windows file isn't there yet isn't offered (kit 1.1)
    good=dict(SRV); SRV['tag']='v9.9.10'
    orig=GH.do_GET
    def no_zip(self):
        if self.path.startswith('/release'):
            b=json.dumps({'tag_name':'v9.9.10','html_url':'x','body':'','assets':[]}).encode(); self.send_response(200); self.end_headers(); self.wfile.write(b); return
        return orig(self)
    GH.do_GET=no_zip; s=req(base+'/api/version?force=1')[1]
    check('a release without its Windows file is not offered', s['latest']=='9.9.10' and not s['update'], s.get('update'))
    GH.do_GET=orig; SRV.update(good); req(base+'/api/version?force=1')
    # quitting: the engine stops and exits by itself
    t0=time.time(); p.send_signal(signal.SIGUSR2); code=p.wait(timeout=15)
    check('quitting asks the engine to close, and it does (exit 0)', code==0 and time.time()-t0<12, code)
    # ---- the next start: "Updated to X", or why it failed ----
    p,base=start('1.0.1'); time.sleep(1)
    s=req(base+'/api/version')[1]
    check('after an update: "Updated to 1.0.1"', s['notice'] and s['notice']['ok'] and 'Updated to 1.0.1' in s['notice']['text'], s.get('notice'))
    req(base+'/api/update/seen',{}); check('…shown once', req(base+'/api/version')[1]['notice'] is None)
    p.terminate(); p.wait()
    os.makedirs(INST+'/.update',exist_ok=True)
    open(INST+'/.update/result.json','w').write(json.dumps({'ok':False,'step':'waiting','message':'Collection Sorter did not close, so the update was not applied. Nothing was changed.'}))
    p,base=start('1.0.1'); time.sleep(1)
    s=req(base+'/api/version')[1]
    check('a failed update is reported with the script\'s reason', s['notice'] and not s['notice']['ok'] and 'did not close' in s['notice']['text'], s.get('notice'))
    p.terminate(); p.wait()
    # a copy that wasn't installed from a release zip says so
    p,base=start('1.0.1',{'CS_APP_FOLDER':ROOT+'/nowhere'}); time.sleep(0.5)
    s=req(base+'/api/version')[1]
    check('a copy without app-info.json says to update by hand', 'by hand' in (s['canUpdate'] or ''), s.get('canUpdate'))
    check('…and refuses to download', req(base+'/api/update/download',{})[0]==400)
finally:
    try: p.terminate()
    except Exception: pass
print('ALL OK' if ok else 'SOME FAILED')
