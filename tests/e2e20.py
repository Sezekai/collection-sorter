import subprocess, os, time, json, shutil, re, urllib.request, sys, threading, glob, sqlite3
from playwright.sync_api import sync_playwright
# 1.8: the phone. Pairing and its guards, the phone screens at both of the Magic V3's screen sizes (outer ~412 px,
# inner ~840 px), every action from the phone, Delete to the (fake) Recycle Bin only, choosing PC folders from the
# phone, the PC window and the phone seeing each other's changes, videos streaming, the back gesture.
ROOT='/tmp/e2e20'; shutil.rmtree(ROOT, ignore_errors=True); os.makedirs(ROOT+'/data'); shutil.copytree('/tmp/corpus', ROOT+'/src')
DEST=ROOT+'/dest'; SORT=ROOT+'/Sort'; BIN=ROOT+'/bin'
for f in ['Zelda','Anime','Pokemon','All Other Art','Real/Images/General','Real/Videos/General']: os.makedirs(f'{DEST}/{f}/NSFW/Very',exist_ok=True)
M=ROOT+'/models'; os.makedirs(M)
for d in ['clip','joytag','wd14']: shutil.copytree('/tmp/dummy/'+d, M+'/'+d)
PPORT=47925
env=dict(os.environ, CS_DATA=ROOT+'/data', CS_TOKEN='t', CS_ROOT=ROOT+'/root', CS_FAKE_BIN=BIN)
p=subprocess.Popen(['node','tests/fake-shell.js'],env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
logs=[]
for l in p.stdout:
    logs.append(l); m=re.match(r'ENGINE_PORT=(\d+)',l)
    if m: port=int(m.group(1)); break
threading.Thread(target=lambda: [logs.append(x) for x in p.stdout], daemon=True).start()
base=f'http://127.0.0.1:{port}'; L=f'http://127.0.0.1:{PPORT}'
def req(url,body=None,h={},method=None):
    r=urllib.request.Request(url,data=json.dumps(body).encode() if body is not None else None,headers={'content-type':'application/json',**h},method=method)
    try:
        x=urllib.request.urlopen(r); return x.status, json.loads(x.read() or b'{}'), x.headers
    except urllib.error.HTTPError as e:
        try: j=json.loads(e.read() or b'{}')
        except Exception: j={}
        return e.code, j, e.headers
def api(path,body=None): return req(base+'/api'+path,body,{'x-token':'t'})[1]
def wait(t=300):
    time.sleep(1)
    for _ in range(t):
        s=api('/state')
        if not s['job'] and not s.get('queue'): return s
        time.sleep(0.5)
ok=True
def check(n,c,i=''):
    global ok; ok&=bool(c); print('PASS' if c else 'FAIL',n,'' if c else i); sys.stdout.flush()
def item(i): return api('/review?scope=any&ids=%d'%i)['items'][0]
try:
    api('/settings',{'destinationRoot':DEST,'sources':[{'path':ROOT+'/src','excludes':[]}],'models':{'dir':M},'tagger':{'device':'cpu','model':'swinv2'},'autoRescan':False,'lookupRoot':SORT+'/Look Up','fhqRoot':SORT+'/Find Higher Quality'})
    wait(); api('/run',{}); wait()
    # ---------- pairing and its guards ----------
    st=api('/phone'); check('phone access is off until turned on', not st['enabled'] and not st['listening'])
    try: urllib.request.urlopen(L+'/phone/hello',timeout=2); check('nothing listens while off', False)
    except Exception: check('nothing listens while off', True)
    r=api('/phone/code',{}); check('no pairing code while off', 'Turn on' in r.get('error',''), r)
    st=api('/phone/settings',{'enabled':True,'port':PPORT}); check('turning it on starts the listener', st['listening'] and st['port']==PPORT, st)
    s,h,_=req(L+'/phone/hello'); check('the PC answers "hello" (for discovery and status)', h.get('app')=='collection-sorter' and h['paired'] is False, h)
    check('an unpaired phone gets nothing from /api', req(L+'/api/state')[0]==401)
    check('…nor the pictures', req(L+'/api/thumb/1')[0]==401)
    c=api('/phone/code',{}); check('a pairing code with a QR code', re.fullmatch(r'\d{6}',c['code']) and '<svg' in c['qr'] and c['link'].startswith('csorter://pair?'), c.get('link'))
    s,r,_=req(L+'/phone/pair',{'code':'000000' if c['code']!='000000' else '111111','name':'x'}); check('a wrong code is refused', s==403, r)
    s,r,hd=req(L+'/phone/pair',{'code':c['code'],'name':'Magic V3'}); key=r.get('key','')
    check('the right code pairs and sets the cookie', s==200 and re.fullmatch(r'[a-f0-9]{64}',key) and 'csd=' in (hd.get('set-cookie') or ''), r)
    check('a code works only once', req(L+'/phone/pair',{'code':c['code'],'name':'y'})[0]==410)
    H={'x-device':key}
    check('the paired phone can use the app', 'counts' in req(L+'/api/state',h=H)[1])
    check('a phone cannot make pairing codes', req(L+'/api/phone/code',{},H)[0]==403)
    check('a phone cannot turn phone access off', req(L+'/api/phone/settings',{'enabled':False},H)[0]==403)
    r=req(L+'/api/pick-folder',{},H)[1]; check('no Windows dialog is opened on the PC for a phone', r.get('unsupported') and r.get('phone'), r)
    r=req(L+'/api/open-folder',{'which':'logs'},H)[1]; check('…nor Explorer', r.get('phone') and not r.get('ok'), r)
    check('the PC window itself still works', 'counts' in api('/state'))
    # videos stream to the phone (ranges)
    vid=[i for i in api('/review?scope=new&limit=200')['items'] if i['kind']=='video']
    if vid:
        rq=urllib.request.Request(L+'/api/file/%d'%vid[0]['id'],headers={'cookie':'csd='+key,'range':'bytes=0-999'}); x=urllib.request.urlopen(rq)
        check('videos stream to the phone in pieces (seeking works)', x.status==206 and len(x.read())==1000, x.status)
    else: check('a video in the test set', False)
    # ---------- the phone screens ----------
    with sync_playwright() as pw:
        b=pw.chromium.launch(); errs=[]
        def phone_page(w,h):
            ctx=b.new_context(viewport={'width':w,'height':h},device_scale_factor=2,is_mobile=True,has_touch=True,user_agent='Mozilla/5.0 (Linux; Android 14; MagicV3 Build/X) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36')
            ctx.add_cookies([{'name':'csd','value':key,'url':L}])
            ctx.add_init_script("document.addEventListener('DOMContentLoaded',()=>{const s=document.documentElement.style;s.setProperty('--sat','32px');s.setProperty('--sab','24px')})")   # what the app sends: status bar, gesture bar
            pg=ctx.new_page(); pg.on('pageerror',lambda e:errs.append(f'{w}: '+str(e)+' @ '+(e.stack or '')[:240])); pg.on('console',lambda m: errs.append(f'{w}: '+m.text) if m.type=='error' else None)
            return pg
        pg=phone_page(412,915); cdp=pg.context.new_cdp_session(pg)
        def finger(x,y,dx,dy,steps=12,hold=0):
            cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
            if hold: time.sleep(hold)
            for i in range(1,steps+1): cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+dx*i/steps,'y':y+dy*i/steps}]}); time.sleep(0.016)
            cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        def pinch(x,y,d0,d1,steps=10):
            cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x-d0/2,'y':y,'id':0},{'x':x+d0/2,'y':y,'id':1}]})
            for i in range(1,steps+1): d=d0+(d1-d0)*i/steps; cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x-d/2,'y':y,'id':0},{'x':x+d/2,'y':y,'id':1}]}); time.sleep(0.02)
            cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        cols=lambda: pg.evaluate("+getComputedStyle(document.querySelector('#grid')).getPropertyValue('--cols')")
        pg.goto(L+'/'); pg.wait_for_timeout(2500)
        check('the PC address opens the phone screens', pg.url.endswith('/m.html#review') or '/m.html' in pg.url, pg.url)
        tiles=pg.locator('#grid .tile'); n0=tiles.count(); check('Art opens with the pictures', n0>0, n0)
        tb=tiles.first.bounding_box(); check('four thumbnails across on the outer screen', 90<=tb['width']<=115 and cols()==4, (tb, cols()))
        check('the top bar clears the status bar', pg.locator('#mtop .mtitle').bounding_box()['y']>=32)
        check('one title, no Art / Real buttons repeated from the menu', pg.locator('#mtop a[href="#real"], #mtop .mseg').count()==0 and 'Art' in pg.inner_text('#mtop'))
        gb=pg.locator('#grid').bounding_box()
        pinch(206, gb['y']+200, 110, 240); pg.wait_for_timeout(500); c_big=cols()
        check('pinching out makes the thumbnails bigger', c_big<4, c_big)
        pg.evaluate("MP().size=3; Browse.draw(true)"); pg.wait_for_timeout(600)
        finger(206, gb['y']+gb['height']*0.8, 0, -400); pg.wait_for_timeout(800)
        mx=pg.evaluate("(g=>g.scrollHeight-g.clientHeight)(document.querySelector('#grid'))"); stp=pg.evaluate("document.querySelector('#grid').scrollTop")
        check('a finger swipe scrolls the thumbnails', mx>20 and stp>=min(150,mx-5), (stp,mx))
        pinch(206, gb['y']+200, 260, 80); pg.wait_for_timeout(500); check('pinching in makes them smaller again', cols()>=4, cols())
        pg.evaluate("MP().size=1; MP().layout='masonry'; Browse.draw(true)"); pg.wait_for_timeout(700)
        hs=pg.evaluate("[...document.querySelectorAll('#grid .mcol')].map(c=>c.children.length)")
        check('masonry: columns filled by height', len(hs)==4 and sum(hs)==pg.locator('#grid .tile').count(), hs)
        pg.evaluate("MP().layout='grid'; Browse.draw(true)"); pg.wait_for_timeout(500)
        tiles=pg.locator('#grid .tile')
        a0=tiles.nth(0).bounding_box(); a3=tiles.nth(3).bounding_box()
        finger(a0['x']+20,a0['y']+20,(a3['x']+20)-(a0['x']+20),(a3['y']+20)-(a0['y']+20),hold=0.6); pg.wait_for_timeout(400)
        check('press, hold and drag selects a run of thumbnails', pg.locator('#grid .tile.sel').count()==4, pg.locator('#grid .tile.sel').count())
        pg.evaluate('mBack()'); pg.wait_for_timeout(300); check('back clears the selection', pg.locator('#grid .tile.sel').count()==0)
        check('no sideways scrolling', pg.evaluate("document.documentElement.scrollWidth<=innerWidth+1"))
        wide=pg.evaluate("[...document.querySelectorAll('button')].filter(b=>b.offsetParent&&b.getBoundingClientRect().height<40&&b.getBoundingClientRect().width>0&&!b.closest('#statusbar,#mtop,.mrates,.mchips,.mtagbar')).map(b=>b.id||b.textContent.trim().slice(0,20))")
        check('buttons are at least 40 px tall (touch)', not wide, wide)
        # viewer
        tiles.nth(1).click(); pg.wait_for_timeout(1200)
        check('tapping a picture opens it full-screen', pg.locator('#mviewer:not(.hidden) #mv_media').count()==1)
        pos0=pg.inner_text('#mv_pos'); box=pg.locator('#mv_stage').bounding_box(); y=box['y']+box['height']/2
        def swipe(dx):
            x0=box['x']+box['width']*(0.8 if dx<0 else 0.2); pg.mouse.move(x0,y); pg.mouse.down()
            for i in range(1,9): pg.mouse.move(x0+dx*i/8,y); pg.wait_for_timeout(15)
            pg.mouse.up(); pg.wait_for_timeout(600)
        swipe(-250); pos1=pg.inner_text('#mv_pos'); check('swipe left shows the next one', pos1.split()[0]==str(int(pos0.split()[0])+1), (pos0,pos1))
        swipe(250); check('swipe right goes back', pg.inner_text('#mv_pos')==pos0, pg.inner_text('#mv_pos'))
        # pinch is two fingers (not in Playwright); double-tap zooms
        m=pg.locator('#mv_media'); mb=m.bounding_box()
        if pg.evaluate("document.querySelector('#mv_media').tagName")=='IMG':
            pg.mouse.click(mb['x']+mb['width']/2, mb['y']+mb['height']/2); pg.wait_for_timeout(120); pg.mouse.click(mb['x']+mb['width']/2, mb['y']+mb['height']/2); pg.wait_for_timeout(400)
            check('double-tap zooms in', 'scale(2.5)' in (pg.evaluate("document.querySelector('#mv_media').style.transform") or ''))
            pg.evaluate('mBack()'); pg.wait_for_timeout(200); check('back first zooms out', 'scale(1)' in pg.evaluate("document.querySelector('#mv_media').style.transform") and pg.locator('#mviewer:not(.hidden)').count()==1)
        vid_id=None
        cur=int(pg.evaluate('VW.id'))
        for k,v in [('very','very'),('nsfw','nsfw'),('general','general')]:
            pg.click(f'#mv_rate [data-r={k}]'); pg.wait_for_timeout(700); it=item(cur); check(f'{v} from the viewer', (it.get('userRating') or it.get('rating'))==v, it.get('userRating'))
        # folder sheet: search and move
        pg.click('#mv_dest'); pg.wait_for_timeout(500)
        check('the folder sheet lists suggestions first', pg.locator('#fs_list .mlabel').first.inner_text().lower().startswith('suggested'))
        pg.fill('#fs_q','pok'); pg.wait_for_timeout(300); check('searching narrows the folders', pg.locator('#fs_list [data-f]').count()==1 and 'Pokemon' in pg.inner_text('#fs_list'))
        pg.locator('#fs_list [data-f]').first.click(); pg.wait_for_timeout(1800)
        it=item(cur); check('picking a folder moves it there', it['status']=='moved' and '/Pokemon/' in it['path'].replace('\\','/'), it['path'])
        check('…and the viewer shows the next one', int(pg.evaluate('VW.id'))!=cur and pg.locator('#mviewer:not(.hidden)').count()==1)
        # approve / reject
        cur=int(pg.evaluate('VW.id')); dest=item(cur).get('userFolder') or item(cur).get('folder')
        pg.click('#mv_ok'); pg.wait_for_timeout(1800); it=item(cur); check('Approve moves it', it['status']=='moved', it)
        cur=int(pg.evaluate('VW.id')); pg.click('#mv_no'); pg.wait_for_timeout(1000); check('Reject marks it', item(cur)['state']=='rejected')
        check('…and goes on to the next', int(pg.evaluate('VW.id'))!=cur)
        # swipe up: the details, with every action
        check('the picture fills the screen, over the status bar', pg.locator('#mv_stage').bounding_box()['y']==0)
        sb=pg.locator('#mv_stage').bounding_box(); finger(206, sb['y']+sb['height']*0.6, 0, -220); pg.wait_for_timeout(1000)
        check('swiping up shows the details', pg.locator('#mviewer.panel').count()==1)
        txt=pg.inner_text('#mv_panel')
        check('the details have the folder, Look Up, Find HQ, the other side, Tag again, Undo and Delete', all(x.lower() in txt.lower() for x in ['Goes to','Look Up','Find HQ','To Real life','Tag again','Undo last move','Delete']), txt[:300])
        check('…and the tags in a tab per tagger', pg.locator('#mi_tabs .tab').count()>=2 and pg.locator('#mi_tags .tg').count()>0)
        cur=int(pg.evaluate('VW.id')); pg.click('#mv_panel [data-a=look]'); pg.wait_for_timeout(1500)
        check('Look Up from the phone', item(cur)['path'].replace('\\','/').startswith(SORT+'/Look Up/'), item(cur)['path'])
        pg.evaluate('mBack()'); pg.wait_for_timeout(400); check('back closes the details first', pg.locator('#mviewer.panel').count()==0 and pg.locator('#mviewer:not(.hidden)').count()==1)
        sn=pg.locator('#msnack'); check('the message is small', sn.bounding_box() is None or sn.bounding_box()['height']<=48)
        pg.wait_for_timeout(1900); check('…and gone within two seconds', pg.locator('#msnack.show').count()==0)
        # Delete: to the (fake) Recycle Bin only
        cur=int(pg.evaluate('VW.id')); path0=item(cur)['path']
        pg.click('#mv_up'); pg.wait_for_timeout(600); pg.click('#mv_panel [data-a=del]'); pg.wait_for_timeout(1500)
        check('Delete sends it to the Recycle Bin on the PC', not os.path.exists(path0) and os.path.exists(os.path.join(BIN, os.path.basename(path0))) and item(cur)['status']=='deleted', (path0, os.listdir(BIN) if os.path.isdir(BIN) else None))
        pg.evaluate('mBack()'); pg.wait_for_timeout(300); pg.evaluate('mBack()'); pg.wait_for_timeout(400); check('back closes the details, then the viewer', pg.locator('#mviewer.hidden').count()==1)
        # long-press selects; the bar acts on the selection
        pg.reload(); pg.wait_for_timeout(2000); tiles=pg.locator('#grid .tile')
        t=tiles.nth(0); bb=t.bounding_box(); pg.mouse.move(bb['x']+30,bb['y']+30); pg.mouse.down(); pg.wait_for_timeout(650); pg.mouse.up(); pg.wait_for_timeout(300)
        check('press and hold starts selecting', pg.locator('#grid .tile.sel').count()==1 and 'selected' in pg.inner_text('#mtop'))
        tiles.nth(1).click(); pg.wait_for_timeout(300); check('then a tap adds to it', pg.locator('#grid .tile.sel').count()==2)
        ids=[int(x) for x in pg.eval_on_selector_all('#grid .tile.sel','e=>e.map(x=>x.dataset.id)')]
        pg.click('#bulk [data-r=very]'); pg.wait_for_timeout(900); check('Very on the selection', all((item(i).get('userRating'))=='very' for i in ids))
        pg.click('#mb_ok'); pg.wait_for_timeout(2000); check('Approve on the selection moves both', all(item(i)['status']=='moved' for i in ids))
        check('the selection bar goes away', pg.locator('#bulk.hidden').count()==1 and 'selected' not in pg.inner_text('#mtop'))
        # filters
        pg.click('#mt_filter'); pg.wait_for_timeout(900); n_all=pg.evaluate('RV.total')
        pg.locator('.mchips[data-k=kind] [data-v=video]').click(); pg.wait_for_timeout(800)
        check('the filter shows only videos', pg.evaluate("RV.items.every(i=>i.kind==='video')") and pg.evaluate('RV.total')<=n_all)
        pg.click('#mf_reset'); pg.wait_for_timeout(800)
        # menu and every screen
        pg.click('#mt_menu'); pg.wait_for_timeout(400); check('the menu opens with every section', pg.locator('#mdrawer nav a').count()>=15)
        pg.locator('#mdrawer nav a[href="#real"]').click(); pg.wait_for_timeout(1200); check('Real life from the menu', 'Real' in pg.inner_text('#mtop') and pg.evaluate('curRoute()')=='real')
        for r in ['unsorted','tags','sets','dupes','knows','examples','rules','undo','setup','look','settings']:
            pg.evaluate(f"location.hash='#{r}'"); pg.wait_for_timeout(1300)
            side=pg.evaluate("document.documentElement.scrollWidth>innerWidth+1 || [...document.querySelectorAll('#view')].some(v=>v.scrollWidth>v.clientWidth+1)")
            check(f'{r} on the phone: shows, no sideways scroll', pg.evaluate('curRoute()')==r and not side and len(pg.inner_text('#view'))>10)
        # Tags: pick a tag
        pg.evaluate("location.hash='#tags'"); pg.wait_for_timeout(1300); pg.click('#mt_tags'); pg.wait_for_timeout(1200)
        if pg.locator('#mt_list [data-t]').count():
            t0=pg.locator('#mt_list [data-t]').first.get_attribute('data-t'); pg.locator('#mt_list [data-t] span').first.click(); pg.wait_for_timeout(900)
            check('picking a tag filters the list', pg.evaluate('RV.tinc.length')==1, t0)
            pg.evaluate('mBack()'); pg.wait_for_timeout(300); check('…shown as a chip', t0 in pg.inner_text('#mtagbar'))
        else: check('tags to pick', False)
        # choosing a folder on the PC (Setup / Examples use it)
        pg.evaluate("location.hash='#setup'"); pg.wait_for_timeout(1000)
        pg.evaluate("window._pick = api('/pick-folder', {}); 0"); pg.wait_for_timeout(800)
        check('choosing a folder opens the PC folder browser on the phone', pg.locator('#pf_body .mrow').count()>0 and ROOT in pg.inner_text('#pf_body'))
        pg.locator('#pf_body .mrow', has_text='Zelda').click(); pg.wait_for_timeout(600); pg.click('#pf_use'); pg.wait_for_timeout(300)
        check('…and returns the folder chosen', pg.evaluate('window._pick.then(r=>r.path)').replace('\\','/').endswith('/dest/Zelda'))
        # the phone's look is its own: changing it there leaves the PC's alone
        pc_before=api('/appearance'); pg.evaluate("location.hash='#look'"); pg.wait_for_timeout(1200)
        check('the phone Look screen says it is the phone\'s own', pg.locator('#mlooknote').count()==1)
        check('the phone starts with touch-sized text and buttons', pg.evaluate('LOOK.sizes.text')==14 and pg.evaluate('LOOK.sizes.control')==40, pg.evaluate('LOOK.sizes'))
        pg.evaluate("setSizes({...LOOK.sizes, scale: 80, text: 12})"); pg.evaluate("T && 1"); pg.wait_for_timeout(1000)
        pc_after=api('/appearance'); ph=req(L+'/api/appearance',h=H)[1]
        check('sizes changed on the phone stay on the phone', ph.get('sizes',{}).get('scale')==80 and (pc_after.get('sizes') or {}).get('scale')==(pc_before.get('sizes') or {}).get('scale') and pc_after.get('sizes')==pc_before.get('sizes'), (ph.get('sizes'), pc_before.get('sizes'), pc_after.get('sizes')))
        check('…and buttons stay big enough to touch', int(pg.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--ch')").replace('px',''))>=36)
        pg.evaluate("setSizes({...LOOK.sizes, scale: 100, text: 14})"); pg.wait_for_timeout(500)
        # Settings → Phone on the phone: who it is, no pairing controls
        pg.evaluate("location.hash='#settings'"); pg.wait_for_timeout(900); pg.click('[data-sec=phone]'); pg.wait_for_timeout(900)
        check('Settings → Phone on the phone shows this phone, without pairing controls', 'Magic V3' in pg.inner_text('#view') and pg.locator('#ph_pair').count()==0 and pg.locator('#ph_forget').count()==1)
        # back: from another screen goes to Art, then leaves
        check('back from a screen goes to Art', pg.evaluate('mBack()') and pg.evaluate('curRoute()')=='review')
        pg.wait_for_timeout(600); check('back on Art with nothing open leaves the app', pg.evaluate('mBack()') is False)
        pg.screenshot(path=ROOT+'/phone_412.png')
        # ---------- the PC window and the phone see each other's changes ----------
        pc=b.new_page(viewport={'width':1600,'height':1000}); pc.goto(base+'/?t=t#review'); pg.goto(L+'/m.html#review'); pc.wait_for_timeout(2000); pg.wait_for_timeout(2000)
        common=[int(x) for x in pg.eval_on_selector_all('#grid .tile','e=>e.map(x=>x.dataset.id)') if pc.locator(f'#grid .tile[data-id="{x}"]').count()]
        if len(common)>=2:
            a,bid=common[0],common[1]
            pc.locator(f'#grid .tile[data-id="{a}"]').click(); pc.keyboard.press('v'); pc.wait_for_timeout(1500)
            check('a rating set on the PC shows on the phone', pg.locator(f'#grid .tile[data-id="{a}"] .mrate.r-very').count()==1)
            pg.locator(f'#grid .tile[data-id="{bid}"]').click(); pg.wait_for_timeout(1000); pg.click('#mv_ok'); pg.wait_for_timeout(2500)
            check('a picture approved on the phone leaves the PC list', pc.locator(f'#grid .tile[data-id="{bid}"]').count()==0)
        else: check('pictures shown on both', False, common)
        pc.close()
        # ---------- the inner (unfolded) screen ----------
        pw2=phone_page(840,900); pw2.goto(L+'/m.html#real'); pw2.wait_for_timeout(2200)
        cols=pw2.evaluate("getComputedStyle(document.querySelector('#grid')).gridTemplateColumns.split(' ').length")
        check('inner screen: more thumbnails across', cols>=5, cols)
        pw2.locator('#grid .tile').first.click(); pw2.wait_for_timeout(1200)
        vb=pw2.locator('#mviewer').bounding_box(); gb=pw2.locator('#grid .tile').first.bounding_box()
        check('inner screen: the picture opens beside the grid', vb['x']>300 and gb['x']<vb['x'] and pw2.locator('#grid .tile.cur').count()==1, (vb,gb))
        pw2.locator('#grid .tile').nth(1).click(); pw2.wait_for_timeout(900); check('inner screen: tapping another thumbnail shows it', pw2.locator('#grid .tile.cur').nth(0).get_attribute('data-id')==pw2.locator('#grid .tile').nth(1).get_attribute('data-id'))
        pw2.screenshot(path=ROOT+'/phone_840.png')
        check('no page errors', not errs, errs[:6])
        b.close()
    # ---------- removing the phone on the PC ----------
    dev=api('/phone')['devices'][0]; check('the PC lists the phone with when it was last used', dev['name']=='Magic V3' and dev['lastSeen'], dev)
    api('/phone/remove',{'id':dev['id']}); check('removed on the PC: the phone is refused at once', req(L+'/api/state',h=H)[0]==401)
    api('/phone/settings',{'enabled':False}); time.sleep(0.4)
    try: urllib.request.urlopen(L+'/phone/hello',timeout=2); check('turning it off stops the listener', False)
    except Exception: check('turning it off stops the listener', True)
finally:
    p.terminate()
    try: p.wait(5)
    except Exception: p.kill()
print(''.join(l for l in logs if 'ERROR' in l)[:1500])
print('ALL OK' if ok else 'FAILED')
