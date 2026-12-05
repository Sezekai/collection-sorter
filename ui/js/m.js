// =====================================================================================
//  THE PHONE SCREENS (m.html). The engine and every screen's logic are the PC app's own; this file gives them a
//  touch layout: a top bar + side drawer, a full-screen picture grid, a swipe viewer with big buttons, bottom sheets
//  for folders, filters and "more", and the job strip. On the folding phone's inner screen the open picture sits
//  beside the grid. Loaded after the PC scripts (it replaces boot.js), and only in m.html.
// =====================================================================================
'use strict';
const PH = { app: !!window.CSPhone, sheet: null, drawer: false, vopen: false, lastFolders: [], longT: null };
try { PH.lastFolders = JSON.parse(localStorage.getItem('cs_recent') || '[]'); } catch { PH.lastFolders = []; }
const haptic = () => { try { if (window.CSPhone && CSPhone.haptic) CSPhone.haptic(); else if (navigator.vibrate) navigator.vibrate(12); } catch { /* none */ } };
const wide = () => innerWidth >= 700;
document.body.classList.toggle('inapp', PH.app);

// ---- sizes: a phone has its own (touch targets ≥ 44 px), whatever the PC's Look → Sizes say ----
applySizes = function () {
  const st = document.documentElement.style; const t = 15;
  const set = { fs: t, 'fs-s': 13.5, 'fs-xs': 12.5, 'fs-h': 17, 'fs-t': 20, 'nav-fs': 16, 'nav-ic': 22, brand: 30, ic: 20, ch: 44, rh: 44, 'ch-s': 38, chip: 24, tb: 52, sb: 44 };
  for (const [k, v] of Object.entries(set)) st.setProperty('--' + k, v + 'px');
  st.setProperty('--zoom', '1'); st.zoom = '';
  try { const bg = LOOK.current.background; document.querySelector('meta[name=theme-color]').content = bg.ground; if (window.CSPhone && CSPhone.setBars) CSPhone.setBars(bg.ground); } catch { /* default colour */ }
};

// ---- the engine calls that open a Windows dialog get the phone's own folder browser instead ----
const pcApi = api;
api = async function (path, body, method) {
  if (path === '/pick-folder') return pickPcFolder('Choose a folder on the PC');
  if (path === '/storage/move' && body && !body.dest) { const r = await pickPcFolder('Choose the new place on the PC'); if (!r.path) return { cancelled: true }; body = { ...body, dest: r.path }; }
  try { return await pcApi(path, body, method); } catch (e) { if (/not paired|was removed on the PC/i.test(e.message)) showPair(true); throw e; }
};
// history: the back gesture/button closes what is open (sheet, viewer, drawer, selection) before leaving a screen
navPush = function () {}; navReplace = function () {};
window.addEventListener('popstate', (e) => { e.stopImmediatePropagation(); mClose(); }, true);   // a screen change (hash) is shown by the hashchange handler
const mPush = () => { if (!PH.app) try { history.pushState({ m: 1 }, '', location.href); } catch { /* no history */ } };

// =====================================================================================
//  TOP BAR, DRAWER, JOB STRIP
// =====================================================================================
const M_TITLES = { review: 'Art', real: 'Real life', unsorted: 'Unsorted', tags: 'Tags', sets: 'Connected sets', dupes: 'Duplicates', knows: 'What it knows', examples: 'Examples', rules: 'Rules & ranking', undo: 'Undo', setup: 'Setup', settings: 'Settings', look: 'Look' };
function mTop() {
  const r = curRoute(); const v = views[r] || {}; const n = RV && v.browse ? RV.sel.size : 0;
  const c = S.counts || {};
  const seg = (r === 'review' || r === 'real') ? `<span class="mseg"><a href="#review" class="${r === 'review' ? 'on' : ''}">Art<em>${c.art_pending ? fmtNum(c.art_pending) : ''}</em></a><a href="#real" class="${r === 'real' ? 'on' : ''}">Real<em>${c.real_pending ? fmtNum(c.real_pending) : ''}</em></a></span>` : `<b class="mtitle">${esc(M_TITLES[r] || r)}</b>`;
  const filt = v.browse ? `<button class="mic" id="mt_filter" aria-label="Filter and sort">${micon('filter')}${filterCount() ? `<i class="dot">${filterCount()}</i>` : ''}</button>` : '';
  $('#mtop').innerHTML = n
    ? `<button class="mic" id="mt_clear" aria-label="Clear the selection">${icon('x')}</button><b class="mtitle">${fmtNum(n)} selected</b><span class="grow"></span><button class="mtext" id="mt_all">All</button>`
    : `<button class="mic" id="mt_menu" aria-label="Menu">${icon('menu')}</button>${seg}<span class="grow"></span>${v.browse && r !== 'review' && r !== 'real' ? `<span class="mcount" id="mt_count">${RV.total != null ? fmtNum(RV.total) : ''}</span>` : ''}${filt}`;
  const on = (id, f) => { const e = $('#' + id); if (e) e.onclick = f; };
  on('mt_menu', openDrawer); on('mt_filter', openFilter); on('mt_clear', () => Browse.deselectAll()); on('mt_all', () => Browse.selectAll());
}
const MICONS = {
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>', back: '<path d="M15 5l-7 7 7 7"/>', more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  folder: '<path d="M3 7h6l2 2h10v10H3z"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 8v.01M12 11v5"/>', ok: '<path d="M5 12l5 5 9-10"/>', no: '<path d="M18 6L6 18M6 6l12 12"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>', phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
};
const micon = (n) => `<svg class="ic" viewBox="0 0 24 24">${MICONS[n] || ICONS[n] || ''}</svg>`;

function openDrawer() {
  const c = S.counts || {}; const lanes = S.lanes || []; const un = lanes.find((l) => l.lane === 'unsorted');
  const badge = { review: c.art_pending, real: c.real_pending, unsorted: un ? un.n : 0, dupes: c.dupe_groups, sets: c.sets_pending };
  const r = curRoute();
  const a = (id, label) => `<a href="#${id}" class="${r === id ? 'on' : ''}">${icon(id)}<span>${esc(label)}</span>${badge[id] ? `<em>${fmtNum(badge[id])}</em>` : ''}</a>`;
  $('#mdrawer').innerHTML = `<div class="mdpanel"><div class="mdbrand"><span class="logo"><svg viewBox="0 0 24 24">${ICONS.logo}</svg></span><span>Collection Sorter</span></div>
    <div class="mdpc">${micon('phone')}<span>${esc(PH.pc || 'Your PC')}</span></div>
    <nav>${a('review', 'Art')}${a('real', 'Real life')}${a('unsorted', 'Unsorted')}${a('tags', 'Tags')}${a('sets', 'Connected sets')}${a('dupes', 'Duplicates')}<hr>${a('knows', 'What it knows')}${a('examples', 'Examples to learn from')}${a('rules', 'Rules & ranking')}${a('undo', 'Undo')}<hr>${a('setup', 'Setup')}${a('look', 'Look')}${a('settings', 'Settings')}
    <a href="#" id="md_log">${icon('log')}<span>Log</span></a><a href="#" id="md_refresh">${micon('refresh')}<span>Refresh</span></a></nav>
    <div class="mdfoot small faint">${fmtNum(c.files)} files · ${fmtNum(c.pending)} to review · ${fmtNum(c.moved)} moved</div></div><div class="mdshade"></div>`;
  $('#mdrawer').classList.remove('hidden'); requestAnimationFrame(() => $('#mdrawer').classList.add('open')); PH.drawer = true; mPush();
  $('.mdshade').onclick = closeDrawer; $$('#mdrawer nav a[href^="#"]:not([href="#"])').forEach((x) => (x.onclick = () => closeDrawer()));
  $('#md_log').onclick = (e) => { e.preventDefault(); closeDrawer(); Log.open(); };
  $('#md_refresh').onclick = (e) => { e.preventDefault(); closeDrawer(); refreshState().then(() => route()); };
  swipeToClose($('.mdpanel'), 'left', closeDrawer);
}
function closeDrawer() { const d = $('#mdrawer'); d.classList.remove('open'); PH.drawer = false; setTimeout(() => { if (!PH.drawer) d.classList.add('hidden'); }, 220); }
// drag a panel towards its edge to close it
function swipeToClose(el, dir, close) {
  let x0 = null, y0 = 0, dx = 0;
  el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; el.style.transition = 'none'; }, { passive: true });
  el.addEventListener('touchmove', (e) => { if (x0 == null) return; const t = e.touches[0]; const d = dir === 'down' ? t.clientY - y0 : x0 - t.clientX; if (dir !== 'down' && Math.abs(t.clientY - y0) > Math.abs(x0 - t.clientX)) return; if (dir === 'down' && el.scrollTop > 0) return; dx = Math.max(0, d); el.style.transform = dir === 'down' ? `translateY(${dx}px)` : `translateX(${-dx}px)`; }, { passive: true });
  el.addEventListener('touchend', () => { el.style.transition = ''; el.style.transform = ''; if (dx > 80) close(); x0 = null; });
}

// job strip: the PC's status bar, only while something runs or just finished
const pcStatusDraw = Status.draw.bind(Status);
Status.draw = function () { pcStatusDraw(); document.body.classList.toggle('mjob', !!this.p || !!this.result); const sb = $('#statusbar'); if (sb) sb.classList.toggle('res', !this.p); if (sb && this.result && !this.p) { clearTimeout(PH.jobT); PH.jobT = setTimeout(() => { if (!Status.p) { Status.result = null; document.body.classList.remove('mjob'); } }, 8000); } };

// =====================================================================================
//  BOTTOM SHEETS
// =====================================================================================
function sheet(html, opts = {}) {
  const sh = $('#msheet');
  sh.innerHTML = `<div class="msshade"></div><div class="mspanel ${opts.tall ? 'tall' : ''}"><div class="msgrab"></div>${opts.title ? `<div class="mshd"><b>${esc(opts.title)}</b>${opts.sub ? `<span class="small faint">${esc(opts.sub)}</span>` : ''}</div>` : ''}<div class="msbody">${html}</div></div>`;
  sh.classList.remove('hidden'); requestAnimationFrame(() => sh.classList.add('open'));
  PH.sheet = opts; mPush();
  $('.msshade', sh).onclick = closeSheet; swipeToClose($('.mspanel', sh), 'down', closeSheet);
  return $('.msbody', sh);
}
function closeSheet() { const sh = $('#msheet'); if (!PH.sheet) return; const o = PH.sheet; PH.sheet = null; sh.classList.remove('open'); setTimeout(() => { if (!PH.sheet) { sh.classList.add('hidden'); sh.innerHTML = ''; } }, 200); if (o.onClose) o.onClose(); }
// a list of actions in a sheet: [label, fn, { danger, icon, sub }]
function actionSheet(title, items, sub) {
  const b = sheet(`<div class="mlist">${items.filter(Boolean).map((x, i) => `<button class="mrow ${x[2] && x[2].danger ? 'dg' : ''}" data-i="${i}">${x[2] && x[2].icon ? micon(x[2].icon) : ''}<span>${esc(x[0])}${x[2] && x[2].sub ? `<small>${esc(x[2].sub)}</small>` : ''}</span>${x[2] && x[2].more ? '<i class="chev">›</i>' : ''}</button>`).join('')}</div>`, { title, sub });
  const its = items.filter(Boolean);
  $$('[data-i]', b).forEach((e) => (e.onclick = () => { const it = its[+e.dataset.i]; if (!(it[2] && it[2].more)) closeSheet(); setTimeout(() => it[1](), it[2] && it[2].more ? 0 : 120); }));
}

// ---- pick a destination folder: the item's suggestions first, then the ones you used last, then all of them (search) ----
async function folderSheet(its, done) {
  if (!CHOICES.length) await loadChoices();
  const sug = []; const add = (f, why) => { if (f && !sug.some((x) => x.f === f) && CHOICES.includes(f)) sug.push({ f, why }); };
  if (its.length === 1) { const it = its[0]; add(it.userFolder || it.folder, 'Suggested'); (it.alt || []).forEach((a) => add(a.folder, a.score != null ? Math.round(a.score * 100) + '%' : '')); }
  else { const cnt = {}; its.forEach((i) => { const f = i.userFolder || i.folder; if (f) cnt[f] = (cnt[f] || 0) + 1; }); Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 4).forEach(([f, n]) => add(f, `${n} of ${its.length}`)); }
  PH.lastFolders.forEach((f) => add(f, 'Recent'));
  const b = sheet(`<div class="msearch">${micon('search')}<input type="search" id="fs_q" placeholder="Search ${fmtNum(CHOICES.length)} folders" autocomplete="off" enterkeyhint="search"></div><div class="mlist" id="fs_list"></div>`, { title: its.length === 1 ? 'Move to folder' : `Move ${fmtNum(its.length)} to folder`, sub: 'It moves straight away; Undo puts it back.', tall: true });
  const list = $('#fs_list', b); const q = $('#fs_q', b);
  const row = (f, why) => `<button class="mrow" data-f="${esc(f)}">${micon('folder')}<span>${esc(f)}</span>${why ? `<small class="why">${esc(why)}</small>` : ''}</button>`;
  const draw = () => {
    const t = q.value.trim().toLowerCase();
    if (!t) { list.innerHTML = (sug.length ? `<div class="mlabel">Suggested and recent</div>${sug.map((x) => row(x.f, x.why)).join('')}` : '') + `<div class="mlabel">All folders</div>${CHOICES.map((f) => row(f)).join('')}`; return; }
    const words = t.split(/\s+/); const hit = CHOICES.filter((f) => { const l = f.toLowerCase(); return words.every((w) => l.includes(w)); }).sort((a, b) => (a.toLowerCase().startsWith(t) ? 0 : 1) - (b.toLowerCase().startsWith(t) ? 0 : 1) || a.length - b.length).slice(0, 200);
    list.innerHTML = hit.length ? hit.map((f) => row(f)).join('') : '<p class="empty small">No folder has that in its name.</p>';
  };
  draw(); q.oninput = draw;
  list.onclick = (e) => { const r = e.target.closest('[data-f]'); if (!r) return; const f = r.dataset.f; PH.lastFolders = [f, ...PH.lastFolders.filter((x) => x !== f)].slice(0, 6); try { localStorage.setItem('cs_recent', JSON.stringify(PH.lastFolders)); } catch { /* fine */ } closeSheet(); done(f); };
}
async function moveTo(its, f) {
  haptic(); const ids = its.map((i) => i.id);
  await act(ids, { folder: f, fhq: its.every((i) => i.fhq) ? 1 : 0 }, (x) => (x && x.moved ? `Moved ${ids.length === 1 ? '' : fmtNum(x.moved) + ' '}to ${f}` : `Sent to ${f}`), { url: '/move-to' });
}

// ---- a folder on the PC (Setup, Examples, Storage): the PC has the Windows dialog, the phone gets this ----
function pickPcFolder(title) {
  return new Promise((resolve) => {
    let cur = (S.settings && S.settings.destinationRoot) || ''; let done = false;
    const fin = (v) => { if (done) return; done = true; closeSheet(); resolve({ path: v || null }); };
    const b = sheet('<div id="pf_body"></div>', { title, tall: true, onClose: () => { if (!done) { done = true; resolve({ path: null }); } } });
    const draw = async (p) => {
      let r; try { r = await pcApi('/fs/list?path=' + encodeURIComponent(p || '')); } catch (e) { toast(e.message, true); if (p) return draw(''); return; }
      cur = r.path;
      $('#pf_body', b).innerHTML = `<div class="pfpath"><code>${esc(r.path || 'This PC')}</code></div><div class="mlist">${r.parent != null ? `<button class="mrow" data-p="${esc(r.parent)}">${micon('back')}<span>Up</span></button>` : ''}${r.dirs.map((x) => `<button class="mrow" data-p="${esc(x.path)}">${micon('folder')}<span>${esc(x.name)}</span><i class="chev">›</i></button>`).join('') || '<p class="empty small">No folders in here.</p>'}</div>
        <div class="msactions">${r.path ? '<button id="pf_new">New folder</button>' : ''}<span class="grow"></span><button class="pri" id="pf_use" ${r.path ? '' : 'disabled'}>Use this folder</button></div>`;
      $$('[data-p]', b).forEach((x) => (x.onclick = () => draw(x.dataset.p)));
      const nb = $('#pf_new', b); if (nb) nb.onclick = async () => { const n = await askText('New folder', `Inside <code>${esc(cur)}</code>`, ''); if (!n) return; try { const x = await pcApi('/fs/mkdir', { path: cur, name: n }); draw(x.path); } catch (e) { toast(e.message, true); } };
      $('#pf_use', b).onclick = () => fin(cur);
    };
    draw(cur);
  });
}

// =====================================================================================
//  THE PICTURE LISTS (Art, Real life, Unsorted, Tags): Browse's data and actions, a touch grid
// =====================================================================================
Object.assign(Browse, {
  mount(el, mode) {
    RV = bstate(mode); this.el = el; this.mode = mode;
    el.innerHTML = `${mode === 'tags' ? '<div class="mtagbar" id="mtagbar"></div>' : ''}<div class="mgrid" id="grid"></div><div class="mbar hidden" id="bulk"></div>`;
    this.load(true); if (mode === 'tags') this.drawTagBar();
    const g = $('#grid');
    g.addEventListener('scroll', () => { if (g.scrollTop + g.clientHeight > g.scrollHeight - 900 && RV.items.length < RV.total) this.load(false); }, { passive: true });
    // tap opens (or, while selecting, adds / removes); press and hold starts selecting
    let start = null;
    g.addEventListener('pointerdown', (e) => {
      const t = e.target.closest('.tile'); if (!t) return; start = { x: e.clientX, y: e.clientY, id: +t.dataset.id, long: false };
      clearTimeout(PH.longT); PH.longT = setTimeout(() => { if (!start) return; start.long = true; haptic(); if (!RV.sel.has(start.id)) { RV.sel.add(start.id); RV.last = start.id; } this.paintSel(); }, 430);
    });
    g.addEventListener('pointermove', (e) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) { clearTimeout(PH.longT); start = null; } });
    g.addEventListener('pointercancel', () => { clearTimeout(PH.longT); start = null; });
    g.addEventListener('pointerup', () => {
      clearTimeout(PH.longT); const s = start; start = null; if (!s || s.long) return;
      if (RV.sel.size) { RV.sel.has(s.id) ? RV.sel.delete(s.id) : RV.sel.add(s.id); RV.last = s.id; this.paintSel(); return; }
      openViewer(s.id);
    });
    g.addEventListener('contextmenu', (e) => e.preventDefault());
    mTop();
  },
  drawToolbar() {}, drawSidebar() {}, applyGridPrefs() {}, drawFolders() {}, wireThead() {}, thead() { return ''; },
  async drawTags() { if (this.mode === 'tags') this.drawTagBar(); },
  // Tags: the chosen tags as chips, and a button to pick more
  drawTagBar() {
    const bar = $('#mtagbar'); if (!bar) return;
    const chips = [...RV.tinc.map((t) => ['inc', t]), ...RV.texc.map((t) => ['exc', t])];
    bar.innerHTML = `<button class="pri sm" id="mt_tags">${micon('search')}${chips.length ? 'Tags' : 'Pick tags'}</button>${chips.map(([w, t]) => `<span class="tchip ${w}" data-rm="${w}:${esc(t)}">${w === 'exc' ? 'not ' : ''}${esc(t)} ✕</span>`).join('')}`;
    $('#mt_tags').onclick = () => tagSheet();
    $$('[data-rm]', bar).forEach((c) => (c.onclick = () => { const [w, t] = c.dataset.rm.split(/:(.*)/s); if (w === 'inc') RV.tinc = RV.tinc.filter((x) => x !== t); else RV.texc = RV.texc.filter((x) => x !== t); this.load(true); this.drawTagBar(); }));
  },
  tile(it) {
    const rate = effRating(it); const dest = destOf(it); const ar = it.kind === 'video' ? 'vid' : '';
    return `<div class="tile mt ${RV.sel.has(it.id) ? 'sel' : ''} ${it.state} ${ar}" data-id="${it.id}" data-kind="${it.kind}"><img loading="lazy" draggable="false" src="${thumb(it.id)}" alt="">
      ${rate !== 'general' ? `<span class="mrate r-${rate}">${rate === 'very' ? 'Very' : 'NSFW'}</span>` : ''}${it.kind === 'video' ? `<span class="mdur">▶ ${esc(dur(it.duration) || '')}</span>` : ''}${it.fhq ? '<span class="mfhq">HQ</span>' : ''}
      ${it.state === 'approved' ? '<span class="mst ok">✓</span>' : it.state === 'rejected' ? '<span class="mst bad">✕</span>' : ''}<span class="mck">✓</span>
      <span class="mdest">${esc(dest ? dest.split('/').slice(-2).join(' / ') : 'Choose a folder')}</span></div>`;
  },
  refreshTile(it) { const t = $(`#grid .tile[data-id="${it.id}"]`); if (t) t.outerHTML = this.tile(it); if (PH.vopen && VW.id === it.id) vDraw(); },
  draw(reset) {
    const g = $('#grid'); if (!g) return;
    if (reset || !g.querySelector('.tile')) g.innerHTML = RV.items.length ? '' : `<div class="empty">${this.emptyText()}</div>`;
    const start = g.querySelectorAll('.tile').length;
    g.insertAdjacentHTML('beforeend', RV.items.slice(start).map((i) => this.tile(i)).join(''));
    this.updateCount(); this.bulk(); if (PH.vopen) vMark();
  },
  updateCount() { const c = $('#mt_count'); if (c) c.textContent = fmtNum(RV.total); },
  paintSel() { $$('#grid .tile').forEach((x) => x.classList.toggle('sel', RV.sel.has(+x.dataset.id))); document.body.classList.toggle('selecting', RV.sel.size > 0); this.bulk(); mTop(); },
  selectAll() { RV.items.forEach((i) => RV.sel.add(i.id)); this.paintSel(); },
  deselectAll() { RV.sel.clear(); this.paintSel(); },
  // the selection bar (bottom): Approve, Reject, Folder, General / NSFW / Very, More
  bulk() {
    const b = $('#bulk'); if (!b) return; const n = RV.sel.size; b.classList.toggle('hidden', !n); document.body.classList.toggle('selecting', n > 0); if (!n) return;
    const its = selItems(); const cr = this.commonRating(); const isNew = RV.cfg.scope === 'new';
    b.innerHTML = `<div class="mrates">${[['general', 'G', 'General'], ['nsfw', 'N', 'NSFW'], ['very', 'V', 'Very']].map(([r, k, l]) => `<button class="r-${r} ${cr === r ? 'on' : ''}" data-r="${r}">${l}</button>`).join('')}</div>
      <div class="mbtns">${isNew ? `<button class="bad" id="mb_no">${micon('no')}<span>Reject</span></button>` : ''}<button id="mb_folder">${micon('folder')}<span>Folder</span></button><button id="mb_more">${micon('more')}<span>More</span></button>${isNew ? `<button class="ok" id="mb_ok">${micon('ok')}<span>Approve</span></button>` : ''}</div>`;
    const ids = () => [...RV.sel];
    $$('[data-r]', b).forEach((x) => (x.onclick = async () => { haptic(); await this.setRating(ids(), x.dataset.r); this.bulk(); }));
    const on = (id, f) => { const e = $('#' + id); if (e) e.onclick = f; };
    on('mb_ok', async () => { haptic(); await this.approve(); });
    on('mb_no', async () => { haptic(); await act(ids(), { action: 'reject' }, 'Rejected'); });
    on('mb_folder', () => folderSheet(its, (f) => moveTo(selItems(), f)));
    on('mb_more', () => moreSheet(selItems(), false));
  },
});
const pcRemoveIds = Browse.removeIds.bind(Browse);
Browse.removeIds = function (ids) { pcRemoveIds(ids); mTop(); };

// "More": everything else you can do to one picture or a selection
function moreSheet(its, inViewer) {
  if (!its.length) return; const ids = its.map((i) => i.id); const one = its.length === 1 ? its[0] : null;
  const isNew = its.every((i) => i.status !== 'moved');
  const toReal = its.some((x) => (x.realness || 'art') === 'art');
  const fhqOn = its.every((i) => i.fhq);
  actionSheet(one ? one.name : `${fmtNum(its.length)} selected`, [
    ['Look Up', () => Browse.lookUp(ids), { icon: 'lookup', sub: 'Send to the Look Up folder' }],
    isNew && [fhqOn ? 'Find HQ: off' : 'Find higher quality', () => Browse.toggleFhq(ids), { icon: 'fhq', sub: 'Approved files go to the Find Higher Quality folder' }],
    isNew && [toReal ? 'Move to Real life' : 'Move to Art', () => Browse.markReal(toReal, ids), { icon: toReal ? 'real' : 'review', sub: 'Wrong side? It goes to the other list' }],
    ['Tag again…', () => tagAgainSheet(ids), { icon: 'tagagain', more: true }],
    isNew && its.some((i) => i.state !== 'pending') && ['Clear my choice', () => act(ids, { action: 'clearChoice' }, 'Choice cleared'), { icon: 'undo' }],
    one && ['Details and tags', () => infoSheet(one), { icon: 'info', more: true }],
    !inViewer && RV.cfg.scope === 'new' && ['Approve everything shown', approveAllShown, { icon: 'check', sub: `All ${fmtNum(RV.total)} matching the filters` }],
    ['Undo the last move', () => undoLastMove(), { icon: 'undo' }],
    ['Delete', () => Browse.recycle(ids), { icon: 'trash', danger: true, sub: 'To the Recycle Bin on the PC' }],
  ]);
}
function tagAgainSheet(ids) { const items = tagAgainItems(ids).filter(Array.isArray); actionSheet(ids.length === 1 ? 'Tag again with' : `Tag ${fmtNum(ids.length)} again with`, items.map(([label, fn, o]) => [label, fn, { icon: 'tagagain', sub: o && o.note ? o.note : '' }])); }
async function approveAllShown() {
  if (!(await confirmBox('Approve and move everything shown?', `All ${fmtNum(RV.total)} files matching the current list and filters are moved straight away. Undo puts them back.`, 'Approve &amp; move'))) return;
  try { const r = await api('/suggestion', { filter: Browse.filterBody(), action: 'approve' }); toast(approveMsg(r)); RV.sel.clear(); Browse.refresh(); refreshState(); } catch (e) { toast(e.message, true); }
}
// what a picture is: name, size, why that folder, and every tagger's tags in tabs
async function infoSheet(it) {
  const b = sheet(`<div class="minfo"><div class="kv"><span>File</span><b>${esc(it.name)}</b></div><div class="kv"><span>Where</span><code>${esc(it.path)}</code></div>
    <div class="kv"><span>Size</span><b>${it.w ? `${it.w} × ${it.h} · ` : ''}${it.size ? fmtSize(it.size) : ''}${it.kind === 'video' && it.duration ? ' · ' + dur(it.duration) : ''}</b></div>
    <div class="kv"><span>Goes to</span><b>${esc(destOf(it) || '—')}</b>${it.score != null ? ` <span class="faint">${Math.round(it.score * 100)}% sure</span>` : ''}</div>
    ${it.reason ? `<div class="kv"><span>Why</span><span>${esc(it.reason)}</span></div>` : ''}${it.series ? `<div class="kv"><span>Series</span><span>${esc(it.series)}</span></div>` : ''}
    <div class="ttabs" id="mi_tabs"></div><div class="tags" id="mi_tags"><span class="faint small">Loading tags…</span></div></div>`, { title: 'Details', tall: true });
  let r; try { r = await api('/tags/file?id=' + it.id); } catch (e) { $('#mi_tags', b).textContent = e.message; return; }
  const sets = r.sets || []; if (!sets.length) { $('#mi_tags', b).innerHTML = '<span class="faint small">No tags yet.</span>'; return; }
  const show = (i) => { $$('#mi_tabs .tab', b).forEach((t, j) => t.classList.toggle('on', i === j)); $('#mi_tags', b).innerHTML = sets[i].tags.map((t) => `<span class="tg c${t.cat || 0}">${esc(t.tag)} <i>${Math.round(t.conf * 100)}</i></span>`).join('') || '<span class="faint small">None.</span>'; };
  $('#mi_tabs', b).innerHTML = sets.map((x, i) => `<button class="tab" data-i="${i}">${esc(x.src === '' ? `Sorting (${tagSrcName(r.sortTagger || '')})` : tagSrcName(x.src))}</button>`).join('');
  $$('#mi_tabs .tab', b).forEach((t) => (t.onclick = () => show(+t.dataset.i))); show(0);
}

// ---- filters and sorting for the list on screen ----
function filterCount() { if (!RV) return 0; return [RV.folder, RV.kind, RV.rating, RV.q, RV.fhq, RV.state].filter(Boolean).length; }
async function openFilter() {
  const c = RV.cfg; let folders = [];
  if (c.lanes) { try { folders = await api('/folders?realm=' + (RV.realm || '')); } catch { folders = []; } }
  const seg = (key, opts) => `<div class="mchips" data-k="${key}">${opts.map(([v, l]) => `<button class="${String(RV[key] || '') === v ? 'on' : ''}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
  const sortOpts = SORTS.map(([g, list]) => `<optgroup label="${esc(g)}">${list.map(([v, l]) => `<option value="${v}" ${RV.sort === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>`).join('');
  const fl = folders.filter((f) => f.folder).sort((a, b) => b.n - a.n);
  const b = sheet(`<div class="msearch">${micon('search')}<input type="search" id="mf_q" placeholder="File name or folder" value="${esc(RV.q || '')}" enterkeyhint="search"></div>
    ${c.realmPick ? `<div class="mlabel">Side</div>${seg('realm', [['art', 'Art'], ['real', 'Real life']])}` : ''}
    <div class="mlabel">Type</div>${seg('kind', [['', 'All'], ['image', 'Pictures'], ['video', 'Videos']])}
    <div class="mlabel">Rating</div>${seg('rating', [['', 'All'], ['general', 'General'], ['nsfw', 'NSFW'], ['very', 'Very']])}
    ${c.scope === 'new' ? `<div class="mlabel">Your choice</div>${seg('state', [['', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']])}` : ''}
    <div class="mlabel">Find higher quality</div>${seg('fhq', [['', 'All'], ['1', 'Marked only']])}
    <div class="mlabel">Sort</div><select id="mf_sort">${sortOpts}</select>
    ${fl.length ? `<div class="mlabel">Folder it goes to</div><div class="mlist"><button class="mrow ${RV.folder ? '' : 'on'}" data-folder="">${micon('review')}<span>All folders</span></button>${fl.slice(0, 300).map((f) => `<button class="mrow ${RV.folder === f.folder ? 'on' : ''}" data-folder="${esc(f.folder)}">${micon('folder')}<span>${esc(f.folder)}</span><small class="why">${fmtNum(f.n)}</small></button>`).join('')}</div>` : ''}
    <div class="msactions"><button id="mf_reset">Clear filters</button><span class="grow"></span><button class="pri" id="mf_done">Show ${RV.total != null ? fmtNum(RV.total) : ''}</button></div>`, { title: 'Filter and sort', tall: true });
  const apply = async () => { await Browse.load(true); const d = $('#mf_done', b); if (d) d.textContent = `Show ${fmtNum(RV.total)}`; mTop(); };
  $$('.mchips', b).forEach((g) => g.addEventListener('click', (e) => { const x = e.target.closest('[data-v]'); if (!x) return; RV[g.dataset.k] = x.dataset.v; $$('button', g).forEach((y) => y.classList.toggle('on', y === x)); apply(); }));
  let tm; $('#mf_q', b).oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { RV.q = e.target.value; apply(); }, 350); };
  $('#mf_sort', b).onchange = (e) => { RV.sort = e.target.value; if (RV.sort === 'random') RV.seed = Math.floor(Math.random() * 1e6); apply(); };
  $$('[data-folder]', b).forEach((x) => (x.onclick = () => { RV.folder = x.dataset.folder; $$('[data-folder]', b).forEach((y) => y.classList.toggle('on', y === x)); apply(); }));
  $('#mf_reset', b).onclick = () => { Object.assign(RV, { folder: '', kind: '', rating: '', state: '', q: '', fhq: '', sort: c.sort }); closeSheet(); apply(); };
  $('#mf_done', b).onclick = closeSheet;
}

// ---- Tags: search the tags of the list and include / exclude them ----
async function tagSheet() {
  const b = sheet(`<div class="mchips" id="mt_src">${tagSources().map((k) => `<button class="${(RV.tsrc || '') === k ? 'on' : ''}" data-s="${esc(k)}">${esc(tagSrcName(k))}</button>`).join('')}</div>
    <div class="mchips" id="mt_mode"><button data-m="all" class="${RV.tmode !== 'any' ? 'on' : ''}">Has all of them</button><button data-m="any" class="${RV.tmode === 'any' ? 'on' : ''}">Has any of them</button></div>
    <div class="msearch">${micon('search')}<input type="search" id="mt_q" placeholder="Find a tag" value="${esc(RV.tq || '')}" enterkeyhint="search"></div><div class="small faint" style="margin:4px 2px 8px">Tap to show pictures with it; tap ✕ for pictures without it.</div><div class="mlist" id="mt_list"></div>`, { title: 'Tags', tall: true, onClose: () => Browse.drawTagBar() });
  const load = async () => {
    let r; try { r = await api('/tags?' + Browse.query(0, { tq: RV.tq, limit: 300 })); } catch (e) { return; }
    const list = $('#mt_list', b); if (!list) return; const tags = r.tags || r || [];
    list.innerHTML = tags.map((t) => { const n = t.tag || t[0]; const k = t.n ?? t[1]; const on = RV.tinc.includes(n) ? 'inc' : RV.texc.includes(n) ? 'exc' : ''; return `<div class="mrow tagrow ${on}" data-t="${esc(n)}"><span>${esc(n)}</span><small class="why">${k != null ? fmtNum(k) : ''}</small><button class="ghost sm" data-x="${esc(n)}" aria-label="Without this tag">✕</button></div>`; }).join('') || '<p class="empty small">No tags match.</p>';
  };
  $('#mt_list', b).onclick = (e) => {
    const x = e.target.closest('[data-x]'); const r = e.target.closest('[data-t]'); if (!r) return; const t = r.dataset.t;
    if (x) { RV.tinc = RV.tinc.filter((y) => y !== t); RV.texc = RV.texc.includes(t) ? RV.texc.filter((y) => y !== t) : [...RV.texc, t]; }
    else { RV.texc = RV.texc.filter((y) => y !== t); RV.tinc = RV.tinc.includes(t) ? RV.tinc.filter((y) => y !== t) : [...RV.tinc, t]; }
    r.classList.toggle('inc', RV.tinc.includes(t)); r.classList.toggle('exc', RV.texc.includes(t)); haptic(); Browse.load(true).then(() => mTop());
  };
  $$('#mt_src [data-s]', b).forEach((x) => (x.onclick = () => { RV.tsrc = x.dataset.s; RV.tinc = []; RV.texc = []; $$('#mt_src button', b).forEach((y) => y.classList.toggle('on', y === x)); Browse.load(true); load(); }));
  $$('#mt_mode [data-m]', b).forEach((x) => (x.onclick = () => { RV.tmode = x.dataset.m; $$('#mt_mode button', b).forEach((y) => y.classList.toggle('on', y === x)); Browse.load(true); }));
  let tm; $('#mt_q', b).oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { RV.tq = e.target.value; load(); }, 300); };
  load();
}

// =====================================================================================
//  THE VIEWER: swipe for next / previous, pinch or double-tap to zoom, big buttons at the bottom
// =====================================================================================
const MV = { s: 1, x: 0, y: 0 };
vIt = function () { return RV.items[VW.idx]; };
viewerOpen = function () { return PH.vopen; };
openViewer = async function (id) {
  const i = RV.items.findIndex((x) => x.id === id); if (i < 0) return;
  VW.idx = i; VW.id = id; const v = $('#mviewer');
  if (!PH.vopen) {
    v.innerHTML = `<div class="mvtop"><button class="mic" id="mv_close" aria-label="Close">${micon('back')}</button><span class="mvpos" id="mv_pos"></span><span class="grow"></span><button class="mic" id="mv_info" aria-label="Details">${micon('info')}</button></div>
      <div class="mvstage" id="mv_stage"><div class="mvslide" id="mv_slide"></div></div>
      <div class="mvfoot"><button class="mvdest" id="mv_dest"></button><div class="mrates" id="mv_rate"></div>
        <div class="mbtns" id="mv_btns"><button class="bad" id="mv_no">${micon('no')}<span>Reject</span></button><button id="mv_folder">${micon('folder')}<span>Folder</span></button><button id="mv_more">${micon('more')}<span>More</span></button><button class="ok" id="mv_ok">${micon('ok')}<span>Approve</span></button></div></div>`;
    v.classList.remove('hidden'); PH.vopen = true; document.body.classList.add('vopen'); mPush();
    $('#mv_close').onclick = closeViewerNow;
    $('#mv_info').onclick = () => { const it = vIt(); if (it) infoSheet(it); };
    $('#mv_dest').onclick = $('#mv_folder').onclick = () => { const it = vIt(); if (it) folderSheet([it], async (f) => { await moveTo([it], f); }); };
    $('#mv_more').onclick = () => { const it = vIt(); if (it) moreSheet([it], true); };
    $('#mv_ok').onclick = () => vAct(async (it) => { haptic(); await Browse.approve([it.id]); });
    $('#mv_no').onclick = () => vAct(async (it) => { haptic(); await act([it.id], { action: 'reject' }, 'Rejected'); vStep(1); });
    vGestures($('#mv_stage'));
  }
  vDraw(true); vMark();
};
closeViewerNow = function () {
  const v = $('#mviewer'); const m = $('#mv_media'); if (m && m.pause) { m.pause(); m.removeAttribute('src'); try { m.load(); } catch { /* gone */ } }
  v.classList.add('hidden'); v.innerHTML = ''; PH.vopen = false; VW.id = null; document.body.classList.remove('vopen'); vMark();
};
closeViewer = closeViewerNow;
// after an action took pictures out of the list: show the one that took its place (or close when none are left)
viewerAfterRemove = function (gone) {
  if (!PH.vopen) return; if (!gone.has(VW.id)) { const i = RV.items.findIndex((x) => x.id === VW.id); if (i >= 0) VW.idx = i; vDraw(); return; }
  if (!RV.items.length) return closeViewerNow();
  VW.idx = Math.min(VW.idx, RV.items.length - 1); VW.id = RV.items[VW.idx].id; vDraw(true); vMark();
};
async function vAct(fn) { const it = vIt(); if (!it) return; await fn(it); }
function vStep(d) {
  const n = VW.idx + d; if (n < 0) return toast('This is the first one.', 'info');
  if (n >= RV.items.length) { if (RV.items.length < RV.total) { Browse.load(false).then(() => { if (n < RV.items.length) { VW.idx = n; VW.id = RV.items[n].id; vDraw(true); vMark(); } }); return; } return toast('That was the last one.', 'info'); }
  VW.idx = n; VW.id = RV.items[n].id; vDraw(true); vMark();
  if (RV.items.length - n < 20 && RV.items.length < RV.total) Browse.load(false);
}
// the open picture is outlined in the grid (inner screen) and kept in view
function vMark() { $$('#grid .tile.cur').forEach((t) => t.classList.remove('cur')); if (!PH.vopen) return; const t = $(`#grid .tile[data-id="${VW.id}"]`); if (t) { t.classList.add('cur'); if (wide()) t.scrollIntoView({ block: 'nearest' }); } }
function vDraw(fresh) {
  const it = vIt(); if (!it) return closeViewerNow();
  $('#mv_pos').textContent = `${fmtNum(VW.idx + 1)} of ${fmtNum(RV.total)}`;
  const moved = it.status === 'moved'; const r = effRating(it);
  $('#mv_dest').innerHTML = `${micon('folder')}<span>${esc(destOf(it) || 'Choose a folder')}</span>${it.fhq ? '<i class="chip fhq">Find HQ</i>' : ''}${it.state === 'approved' ? '<i class="chip ok">approved</i>' : it.state === 'rejected' ? '<i class="chip bad">rejected</i>' : ''}${it.score != null && !moved ? `<small>${Math.round(it.score * 100)}%</small>` : ''}`;
  $('#mv_rate').innerHTML = [['general', 'General'], ['nsfw', 'NSFW'], ['very', 'Very']].map(([k, l]) => `<button class="r-${k} ${r === k ? 'on' : ''}" data-r="${k}" ${moved ? 'disabled' : ''}>${l}</button>`).join('');
  $$('#mv_rate [data-r]').forEach((x) => (x.onclick = async () => { haptic(); const cur = vIt(); if (cur) await act([cur.id], { action: 'setRating', rating: x.dataset.r }, null); }));
  $('#mv_ok').style.display = $('#mv_no').style.display = RV.cfg.scope === 'new' && !moved ? '' : 'none';
  if (!fresh) return;
  MV.s = 1; MV.x = 0; MV.y = 0;
  const sl = $('#mv_slide'); const old = $('#mv_media'); if (old && old.pause) { old.pause(); old.removeAttribute('src'); }
  sl.style.transform = ''; sl.innerHTML = it.kind === 'video'
    ? `<video id="mv_media" src="${fileUrl(it.id)}" controls playsinline preload="metadata" poster="${thumb(it.id)}"></video>`
    : `<img id="mv_media" src="${fileUrl(it.id)}" alt="" draggable="false">`;
  const m = $('#mv_media'); if (m.tagName === 'VIDEO') { m.volume = PREFS.volume ?? 0.6; m.muted = !!PREFS.muted; m.onvolumechange = () => { PREFS.volume = m.volume; PREFS.muted = m.muted; savePrefs(); }; }
  // the next pictures load in the background, so a swipe shows them at once
  for (const k of [1, 2, -1]) { const n = RV.items[VW.idx + k]; if (n && n.kind !== 'video') { const im = new Image(); im.src = fileUrl(n.id); } }
}
function vZoom(s, cx, cy) {
  const m = $('#mv_media'); if (!m || m.tagName === 'VIDEO') return;
  const st = $('#mv_stage').getBoundingClientRect(); const ox = cx - st.left - st.width / 2, oy = cy - st.top - st.height / 2;
  const ns = Math.max(1, Math.min(8, s)); MV.x = ox - ((ox - MV.x) * ns) / MV.s; MV.y = oy - ((oy - MV.y) * ns) / MV.s; MV.s = ns; if (MV.s === 1) { MV.x = 0; MV.y = 0; }
  m.style.transform = `translate(${MV.x}px,${MV.y}px) scale(${MV.s})`;
}
function vGestures(stage) {
  const pts = new Map(); let g = null; let lastTap = 0;
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.tagName === 'VIDEO' && e.clientY > stage.getBoundingClientRect().bottom - 70) return;   // the video's own controls
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); stage.setPointerCapture(e.pointerId);
    if (pts.size === 2) { const [a, b] = [...pts.values()]; g = { pinch: true, d0: Math.hypot(a.x - b.x, a.y - b.y), s0: MV.s }; }
    else g = { x0: e.clientX, y0: e.clientY, mx: MV.x, my: MV.y, t: Date.now(), dx: 0, dy: 0 };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId) || !g) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.pinch && pts.size === 2) { const [a, b] = [...pts.values()]; vZoom(g.s0 * (Math.hypot(a.x - b.x, a.y - b.y) / g.d0), (a.x + b.x) / 2, (a.y + b.y) / 2); return; }
    g.dx = e.clientX - g.x0; g.dy = e.clientY - g.y0;
    if (MV.s > 1) { MV.x = g.mx + g.dx; MV.y = g.my + g.dy; const m = $('#mv_media'); if (m) m.style.transform = `translate(${MV.x}px,${MV.y}px) scale(${MV.s})`; return; }
    if (Math.abs(g.dx) > Math.abs(g.dy)) $('#mv_slide').style.transform = `translateX(${g.dx}px)`;
    else if (g.dy > 0) $('#mv_slide').style.transform = `translateY(${g.dy * 0.6}px)`;
  });
  const end = (e) => {
    pts.delete(e.pointerId); if (!g) return; const gg = g; if (pts.size) { if (gg.pinch) g = null; return; } g = null;
    if (gg.pinch) return;
    const sl = $('#mv_slide'); const w = stage.clientWidth; const fast = Date.now() - gg.t < 250;
    if (MV.s === 1 && Math.abs(gg.dx) > Math.abs(gg.dy) && (Math.abs(gg.dx) > w * 0.22 || (fast && Math.abs(gg.dx) > 40))) {
      const d = gg.dx < 0 ? 1 : -1; const n = VW.idx + d;
      if (n < 0 || (n >= RV.items.length && RV.items.length >= RV.total)) { sl.style.transition = 'transform .18s'; sl.style.transform = ''; setTimeout(() => (sl.style.transition = ''), 200); return vStep(d); }
      sl.style.transition = 'transform .16s ease-in'; sl.style.transform = `translateX(${d > 0 ? -w : w}px)`;
      setTimeout(() => { sl.style.transition = 'none'; vStep(d); sl.style.transform = `translateX(${d > 0 ? w : -w}px)`; requestAnimationFrame(() => { sl.style.transition = 'transform .16s ease-out'; sl.style.transform = ''; setTimeout(() => (sl.style.transition = ''), 180); }); }, 150);
      return;
    }
    if (MV.s === 1 && gg.dy > 140 && Math.abs(gg.dy) > Math.abs(gg.dx)) return closeViewerNow();   // pull down to close
    sl.style.transition = 'transform .18s'; sl.style.transform = ''; setTimeout(() => (sl.style.transition = ''), 200);
    // taps: double-tap zooms in / out; a single tap on a picture hides or shows the buttons
    if (Math.abs(gg.dx) < 8 && Math.abs(gg.dy) < 8) {
      const now = Date.now(); const m = $('#mv_media');
      if (now - lastTap < 280 && m && m.tagName !== 'VIDEO') { lastTap = 0; clearTimeout(PH.tapT); vZoom(MV.s > 1 ? 1 : 2.5, e.clientX, e.clientY); return; }
      lastTap = now; if (m && m.tagName !== 'VIDEO') { clearTimeout(PH.tapT); PH.tapT = setTimeout(() => $('#mviewer').classList.toggle('bare'), 290); }
    }
  };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
}

// =====================================================================================
//  BACK: closes what is open, one step at a time (the phone's back gesture, and the browser's)
// =====================================================================================
// the app's back: close what is open, else go back to Art, else leave (the app goes to the background)
function mBack() { if (mClose()) return true; if (curRoute() !== 'review') { location.hash = '#review'; return true; } return false; }
function mClose() {
  if (!$('#modal').classList.contains('hidden')) { closeModal(); return true; }
  if (PH.sheet) { closeSheet(); return true; }
  if (PH.vopen) { if (MV.s > 1) { vZoom(1, 0, 0); return true; } closeViewerNow(); return true; }
  if (PH.drawer) { closeDrawer(); return true; }
  if (!$('#logdrawer').classList.contains('hidden')) { Log.close ? Log.close() : Log.toggle(); return true; }
  if (RV && RV.sel && RV.sel.size && views[curRoute()] && views[curRoute()].browse) { Browse.deselectAll(); return true; }
  return false;
}
window.mBack = mBack;
window.addEventListener('hashchange', () => { if (PH.vopen) closeViewerNow(); if (PH.sheet) closeSheet(); }, true);
const pcRoute = route;
route = function (soft) { pcRoute(soft); mTop(); document.body.classList.toggle('isbrowse', !!(views[curRoute()] || {}).browse); };
const pcUpdateNav = typeof updateNavBadges === 'function' ? updateNavBadges : () => {};
updateNavBadges = function () { pcUpdateNav(); if (!(RV && RV.sel && RV.sel.size)) mTop(); };
addEventListener('resize', () => { document.body.classList.toggle('wide', wide()); });

// =====================================================================================
//  PAIRING (when the page is opened in the phone's browser, or this phone was removed on the PC)
// =====================================================================================
function showPair(removed) {
  const p = $('#mpair'); if (!p.classList.contains('hidden')) return;
  if (PH.app && window.CSPhone && CSPhone.repair) { CSPhone.repair(); return; }
  p.innerHTML = `<div class="mpbox"><span class="logo big"><svg viewBox="0 0 24 24">${ICONS.logo}</svg></span><h1>Collection Sorter</h1>
    <p>${removed ? 'This phone is no longer paired with the PC.' : 'Pair this phone with the PC first.'}</p>
    <ol><li>On the PC: <b>Settings → Phone</b>, turn on <b>Let my phone connect</b>.</li><li>Press <b>Pair a phone</b> and type the 6-digit code here.</li></ol>
    <input id="mp_code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456">
    <input id="mp_name" placeholder="Name for this phone" value="${esc((navigator.userAgent.match(/;\s*([^;)]+)\s+Build/) || [, 'My phone'])[1])}">
    <button class="pri" id="mp_go">Pair</button><p class="small bad" id="mp_err"></p></div>`;
  p.classList.remove('hidden');
  const go = async () => {
    try { const r = await fetch('/phone/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: $('#mp_code').value, name: $('#mp_name').value }) }); const j = await r.json(); if (!r.ok) throw new Error(j.error); location.reload(); }
    catch (e) { $('#mp_err').textContent = e.message; }
  };
  $('#mp_go').onclick = go; $('#mp_code').onkeydown = (e) => { if (e.key === 'Enter') go(); };
}

// =====================================================================================
//  START
// =====================================================================================
(async () => {
  document.body.classList.toggle('wide', wide());
  try { const h = await (await fetch('/phone/hello')).json(); PH.pc = h.name; if (!h.paired) return showPair(false); } catch { /* opened from the PC itself (testing): no pairing */ }
  try { const u = await api('/ui'); if (u && typeof u === 'object') PREFS = { ...PREFS, ...u, show: { ...PREFS.show, ...(u.show || {}) } }; } catch { /* defaults */ }
  await loadLook(); applySizes();
  await refreshState(); await loadChoices(); connectEvents(); Status.draw(); if (S.job) { Status.job({ running: true, name: S.job }); showProgress(S.progress); }
  if (!location.hash || location.hash === '#setup' && (S.counts || {}).pending) location.hash = '#review';
  route(); setInterval(refreshState, 20000);
})();
