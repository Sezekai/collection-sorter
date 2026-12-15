// =====================================================================================
//  THE PHONE SCREENS (m.html). The engine and every screen's logic are the PC app's own; this file gives them a
//  touch layout: a top bar + side menu, a grid or masonry of thumbnails (pinch to change the size, press and hold
//  then drag to select), a full-screen viewer (swipe for next, swipe up for details, pinch to zoom, pull down to
//  close), bottom sheets for folders, filters and tags, and small snackbars. On a folding phone's inner screen the
//  open picture sits beside the thumbnails. Loaded after the PC scripts (it replaces boot.js), and only in m.html.
// =====================================================================================
'use strict';
const PH = { app: !!window.CSPhone, sheet: null, drawer: false, vopen: false, panel: false, recent: [] };
try { PH.recent = JSON.parse(localStorage.getItem('cs_recent') || '[]'); } catch { PH.recent = []; }
const native = (f, ...a) => { try { if (window.CSPhone && typeof CSPhone[f] === 'function') return CSPhone[f](...a); } catch { /* not in the app */ } return undefined; };
const haptic = () => { if (window.CSPhone) native('haptic'); else try { navigator.vibrate && navigator.vibrate(10); } catch { /* none */ } };
const wide = () => innerWidth >= 600;
document.body.classList.toggle('inapp', PH.app);

// ---- this phone's view settings (kept on the phone: they are about its screen) ----
let MPS = null;
const MP = () => { if (!MPS) { try { MPS = JSON.parse(localStorage.getItem('cs_view') || 'null'); } catch { MPS = null; } MPS = { layout: 'grid', size: 1, names: true, full: false, ...(MPS || {}) }; } return MPS; };
const saveMP = () => { try { localStorage.setItem('cs_view', JSON.stringify(MP())); } catch { /* private window: this visit only */ } };
const SIZES = [78, 104, 136, 180];          // thumbnail target widths (CSS px): 5 / 4 / 3 / 2 across on the outer screen, 10 / 8 / 6 / 4 unfolded
const SIZE_NAMES = ['Small', 'Medium', 'Large', 'Huge'];

// ---- sizes: the phone's own (Look → Sizes on the phone changes these, never the PC's). Touch targets stay ≥ 36 px,
//      and "Overall size" scales the sizes themselves (no page zoom, which would break the full-screen layout) ----
const PHONE_SIZES = { text: 14, heading: 130, menuText: 15, menuIcon: 20, brand: 26, icon: 18, control: 40, row: 40, scale: 100 };
const pcNormSizes = normSizes;
normSizes = function (z) { return pcNormSizes(z || PHONE_SIZES); };
applySizes = function () {
  const z = LOOK.sizes || (LOOK.sizes = normSizes(null)); const f = z.scale / 100; const st = document.documentElement.style;
  const set = { fs: z.text, 'fs-s': z.text * 0.89, 'fs-xs': z.text * 0.82, 'fs-h': z.text * 1.1, 'fs-t': (z.text * z.heading) / 100, 'nav-fs': z.menuText, 'nav-ic': z.menuIcon, brand: z.brand, ic: z.icon,
    ch: Math.max(36, z.control), rh: Math.max(36, z.row), 'ch-s': Math.max(30, z.control - 6), chip: Math.max(20, z.text * 1.6), tb: 48, sb: 40 };
  for (const [k, v] of Object.entries(set)) st.setProperty('--' + k, Math.round(v * (k === 'ch' || k === 'rh' || k === 'ch-s' ? Math.max(1, f) : f)) + 'px');
  st.setProperty('--zoom', '1'); st.zoom = '';
  try { const bg = LOOK.current.background; document.querySelector('meta[name=theme-color]').content = bg.ground; native('setBars', bg.ground); } catch { /* default colour */ }
};
function setFull(on) { MP().full = !!on; saveMP(); document.body.classList.toggle('mfull', MP().full); if (!PH.vopen) native('immersive', MP().full); }

// ---- snackbars: small, one at a time, gone in under two seconds (errors stay a little longer) ----
toast = function (msg, err) {
  let s = $('#msnack'); if (!s) { s = document.createElement('div'); s.id = 'msnack'; document.body.appendChild(s); }
  s.className = 'show' + (err === true ? ' err' : ''); s.textContent = msg;
  clearTimeout(PH.snackT); PH.snackT = setTimeout(() => (s.className = ''), err === true ? 3500 : 1700);
  if (err === true && typeof logLine === 'function') logLine(msg, 'e');
};

// ---- the engine calls that open a Windows dialog get the phone's own folder browser instead ----
const pcApi = api;
api = async function (path, body, method) {
  if (path === '/pick-folder') return pickPcFolder('Choose a folder on the PC');
  if (path === '/storage/move' && body && !body.dest) { const r = await pickPcFolder('Choose the new place on the PC'); if (!r.path) return { cancelled: true }; body = { ...body, dest: r.path }; }
  try { return await pcApi(path, body, method); } catch (e) { if (/not paired|was removed on the PC/i.test(e.message)) showPair(true); throw e; }
};
// history: the back gesture/button closes what is open (sheet, viewer, menu, selection) before leaving a screen
navPush = function () {}; navReplace = function () {};
window.addEventListener('popstate', (e) => { e.stopImmediatePropagation(); mClose(); }, true);
const mPush = () => { if (!PH.app) try { history.pushState({ m: 1 }, '', location.href); } catch { /* no history */ } };

const MICONS = {
  filter: '<path d="M4 6h16M7 12h10M10 18h4"/>', back: '<path d="M15 5l-7 7 7 7"/>', more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  folder: '<path d="M3 7h6l2 2h10v10H3z"/>', ok: '<path d="M5 12l5 5 9-10"/>', no: '<path d="M18 6L6 18M6 6l12 12"/>', up: '<path d="M6 15l6-6 6 6"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>', phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  masonry: '<rect x="4" y="4" width="7" height="10" rx="1"/><rect x="13" y="4" width="7" height="6" rx="1"/><rect x="4" y="16" width="7" height="4" rx="1"/><rect x="13" y="12" width="7" height="8" rx="1"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', unfull: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>', pause: '<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor" stroke="none"/>',
  vol: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6"/>', mute: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l4 6M21 9l-4 6"/>',
};
const micon = (n) => `<svg class="ic" viewBox="0 0 24 24">${MICONS[n] || ICONS[n] || ''}</svg>`;

// =====================================================================================
//  TOP BAR, SIDE MENU, JOB STRIP
// =====================================================================================
const M_TITLES = { review: 'Art', real: 'Real life', unsorted: 'Unsorted', tags: 'Tags', sets: 'Connected sets', dupes: 'Duplicates', knows: 'What it knows', examples: 'Examples', rules: 'Rules & ranking', undo: 'Undo', setup: 'Setup', settings: 'Settings', look: 'Look' };
function mTop() {
  const r = curRoute(); const v = views[r] || {}; const n = RV && v.browse ? RV.sel.size : 0;
  const sub = v.browse && RV && RV.total != null ? `${fmtNum(RV.total)}${RV.cfg.scope === 'new' ? ' to review' : ''}` : '';
  const fc = v.browse ? filterCount() : 0;
  $('#mtop').innerHTML = n
    ? `<button class="mic" id="mt_clear" aria-label="Clear the selection">${micon('no')}</button><div class="mtitle"><b>${fmtNum(n)} selected</b></div><button class="mtext" id="mt_all">Select all</button>`
    : `<button class="mic" id="mt_menu" aria-label="Menu">${icon('menu')}</button><div class="mtitle"><b>${esc(M_TITLES[r] || r)}</b>${sub ? `<small id="mt_count">${sub}</small>` : ''}</div>
       ${v.browse ? `<button class="mic" id="mt_view" aria-label="View">${micon(MP().layout === 'masonry' ? 'masonry' : 'grid')}</button><button class="mic" id="mt_filter" aria-label="Filter and sort">${micon('filter')}${fc ? `<i class="dot">${fc}</i>` : ''}</button>` : ''}`;
  const on = (id, f) => { const e = $('#' + id); if (e) e.onclick = f; };
  on('mt_menu', openDrawer); on('mt_filter', openFilter); on('mt_view', viewSheet); on('mt_clear', () => Browse.deselectAll()); on('mt_all', () => Browse.selectAll());
}

function openDrawer() {
  const c = S.counts || {}; const lanes = S.lanes || []; const un = lanes.find((l) => l.lane === 'unsorted');
  const badge = { review: c.art_pending, real: c.real_pending, unsorted: un ? un.n : 0, dupes: c.dupe_groups, sets: c.sets_pending };
  const r = curRoute();
  const a = (id, label) => `<a href="#${id}" class="${r === id ? 'on' : ''}">${icon(id)}<span>${esc(label)}</span>${badge[id] ? `<em>${fmtNum(badge[id])}</em>` : ''}</a>`;
  $('#mdrawer').innerHTML = `<div class="mdpanel"><div class="mdbrand"><span class="logo"><svg viewBox="0 0 24 24">${ICONS.logo}</svg></span><div><b>Collection Sorter</b><small>${micon('phone')}${esc(PH.pc || 'Your PC')}</small></div></div>
    <nav><div class="mdlabel">Review</div>${a('review', 'Art')}${a('real', 'Real life')}${a('unsorted', 'Unsorted')}${a('tags', 'Tags')}${a('sets', 'Connected sets')}${a('dupes', 'Duplicates')}
    <div class="mdlabel">Teach</div>${a('knows', 'What it knows')}${a('examples', 'Examples')}${a('rules', 'Rules & ranking')}${a('undo', 'Undo')}
    <div class="mdlabel">App</div>${a('setup', 'Setup')}${a('look', 'Look')}${a('settings', 'Settings')}<a href="#" id="md_log">${icon('log')}<span>Log</span></a><a href="#" id="md_refresh">${micon('refresh')}<span>Refresh</span></a></nav>
    <div class="mdfoot">${fmtNum(c.files)} files · ${fmtNum(c.pending)} to review · ${fmtNum(c.moved)} moved<a href="#settings/updates" id="navver" class="navver"></a></div></div><div class="mdshade"></div>`;
  $('#mdrawer').classList.remove('hidden'); requestAnimationFrame(() => $('#mdrawer').classList.add('open')); PH.drawer = true; mPush();
  updateVersionText(); $('#navver').onclick = () => closeDrawer();
  $('.mdshade').onclick = closeDrawer; $$('#mdrawer nav a[href^="#"]:not([href="#"])').forEach((x) => (x.onclick = () => closeDrawer()));
  $('#md_log').onclick = (e) => { e.preventDefault(); closeDrawer(); Log.open(); };
  $('#md_refresh').onclick = (e) => { e.preventDefault(); closeDrawer(); refreshState().then(() => route()); };
  dragToClose($('.mdpanel'), 'left', closeDrawer);
}
function closeDrawer() { const d = $('#mdrawer'); d.classList.remove('open'); PH.drawer = false; setTimeout(() => { if (!PH.drawer) d.classList.add('hidden'); }, 200); }
// drag a panel towards its edge to close it (it follows the finger)
function dragToClose(el, dir, close, canStart) {
  let x0 = null, y0 = 0, d = 0, axis = null;
  el.addEventListener('touchstart', (e) => { if (canStart && !canStart(e)) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; d = 0; axis = null; }, { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (x0 == null) return; const t = e.touches[0]; const dx = t.clientX - x0, dy = t.clientY - y0;
    if (!axis) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'; }
    if ((dir === 'down') !== (axis === 'y') || (dir === 'down' && dy < 0)) { x0 = null; return; }
    d = Math.max(0, dir === 'down' ? dy : -dx);
    el.style.transition = 'none'; el.style.transform = dir === 'down' ? `translateY(${d}px)` : `translateX(${-d}px)`;
  }, { passive: true });
  el.addEventListener('touchend', () => { el.style.transition = ''; el.style.transform = ''; if (d > 70) close(); x0 = null; d = 0; });
}

// job strip: the PC's status bar, only while something runs or just finished
const pcStatusDraw = Status.draw.bind(Status);
Status.draw = function () {
  pcStatusDraw(); document.body.classList.toggle('mjob', !!this.p || !!this.result); const sb = $('#statusbar'); if (sb) sb.classList.toggle('res', !this.p);
  if (this.result && !this.p) { clearTimeout(PH.jobT); PH.jobT = setTimeout(() => { if (!Status.p) { Status.result = null; document.body.classList.remove('mjob'); } }, 6000); }
};

// =====================================================================================
//  BOTTOM SHEETS
// =====================================================================================
function sheet(html, opts = {}) {
  const sh = $('#msheet');
  sh.innerHTML = `<div class="msshade"></div><div class="mspanel ${opts.tall ? 'tall' : ''}"><div class="msgrab"></div>${opts.title ? `<div class="mshd"><b>${esc(opts.title)}</b>${opts.sub ? `<small>${esc(opts.sub)}</small>` : ''}</div>` : ''}<div class="msbody">${html}</div></div>`;
  sh.classList.remove('hidden'); requestAnimationFrame(() => sh.classList.add('open'));
  PH.sheet = opts; mPush();
  $('.msshade', sh).onclick = closeSheet;
  const panel = $('.mspanel', sh); const body = $('.msbody', sh);
  dragToClose(panel, 'down', closeSheet, (e) => !body.contains(e.target) || body.scrollTop <= 0);
  return body;
}
function closeSheet() { const sh = $('#msheet'); if (!PH.sheet) return; const o = PH.sheet; PH.sheet = null; sh.classList.remove('open'); setTimeout(() => { if (!PH.sheet) { sh.classList.add('hidden'); sh.innerHTML = ''; } }, 180); if (o.onClose) o.onClose(); }
// a list of actions in a sheet: [label, fn, { danger, icon, sub, more }]
function actionSheet(title, items, sub) {
  const its = items.filter(Boolean);
  const b = sheet(`<div class="mlist">${its.map((x, i) => `<button class="mrow ${x[2] && x[2].danger ? 'dg' : ''}" data-i="${i}">${x[2] && x[2].icon ? micon(x[2].icon) : ''}<span>${esc(x[0])}${x[2] && x[2].sub ? `<small>${esc(x[2].sub)}</small>` : ''}</span>${x[2] && x[2].more ? '<i class="chev">›</i>' : ''}</button>`).join('')}</div>`, { title, sub });
  $$('[data-i]', b).forEach((e) => (e.onclick = () => { const it = its[+e.dataset.i]; if (!(it[2] && it[2].more)) closeSheet(); setTimeout(() => it[1](), it[2] && it[2].more ? 0 : 120); }));
}

// ---- the view: grid or masonry, thumbnail size, folder names, full screen ----
function viewSheet() {
  const p = MP();
  const b = sheet(`<div class="mlabel">Layout</div><div class="mchips" id="vw_lay"><button data-v="grid" class="${p.layout === 'grid' ? 'on' : ''}">${micon('grid')}Grid</button><button data-v="masonry" class="${p.layout === 'masonry' ? 'on' : ''}">${micon('masonry')}Masonry</button></div>
    <div class="mlabel">Thumbnail size <small>(or pinch the thumbnails)</small></div><div class="mchips" id="vw_size">${SIZE_NAMES.map((n, i) => `<button data-v="${i}" class="${p.size === i ? 'on' : ''}">${n}</button>`).join('')}</div>
    <div class="mlabel">Show</div><label class="mtoggle"><span>Folder names on thumbnails<small>Grid only</small></span><input type="checkbox" id="vw_names" ${p.names ? 'checked' : ''}></label>
    <label class="mtoggle"><span>Full screen<small>Hides the phone's status and navigation bars</small></span><input type="checkbox" id="vw_full" ${p.full ? 'checked' : ''}></label>`, { title: 'View' });
  $$('#vw_lay [data-v]', b).forEach((x) => (x.onclick = () => { p.layout = x.dataset.v; saveMP(); $$('#vw_lay button', b).forEach((y) => y.classList.toggle('on', y === x)); Browse.draw(true); mTop(); }));
  $$('#vw_size [data-v]', b).forEach((x) => (x.onclick = () => { setSize(+x.dataset.v); $$('#vw_size button', b).forEach((y) => y.classList.toggle('on', y === x)); }));
  $('#vw_names', b).onchange = (e) => { p.names = e.target.checked; saveMP(); Browse.draw(true); };
  $('#vw_full', b).onchange = (e) => setFull(e.target.checked);
}
// live (during a pinch): the grid just changes its column count, nothing under the fingers is replaced; masonry
// is laid out again when the fingers lift
function setSize(i, live) {
  const p = MP(); i = Math.max(0, Math.min(SIZES.length - 1, i)); if (i === p.size) return; p.size = i; saveMP(); haptic();
  const g = $('#grid');
  if (live && g && p.layout === 'grid') { GV.cols = gridCols(g); g.style.setProperty('--cols', GV.cols); return; }
  if (live) { GG.relayout = true; return; }
  Browse.draw(true);
}

// ---- pick a destination folder: the item's suggestions first, then the ones used last, then all of them ----
async function folderSheet(its, done) {
  if (!CHOICES.length) await loadChoices();
  const sug = []; const add = (f, why) => { if (f && !sug.some((x) => x.f === f) && CHOICES.includes(f)) sug.push({ f, why }); };
  if (its.length === 1) { const it = its[0]; add(it.userFolder || it.folder, 'Suggested'); (it.alt || []).forEach((a) => add(a.folder, a.score != null ? Math.round(a.score * 100) + '%' : '')); }
  else { const cnt = {}; its.forEach((i) => { const f = i.userFolder || i.folder; if (f) cnt[f] = (cnt[f] || 0) + 1; }); Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 4).forEach(([f, n]) => add(f, `${n} of ${its.length}`)); }
  PH.recent.forEach((f) => add(f, 'Recent'));
  const b = sheet(`<div class="msearch">${micon('search')}<input type="search" id="fs_q" placeholder="Search ${fmtNum(CHOICES.length)} folders" autocomplete="off" enterkeyhint="search"></div><div class="mlist" id="fs_list"></div>`, { title: its.length === 1 ? 'Move to folder' : `Move ${fmtNum(its.length)} to folder`, sub: 'Moves straight away. Undo puts it back.', tall: true });
  const list = $('#fs_list', b); const q = $('#fs_q', b);
  const row = (f, why) => `<button class="mrow" data-f="${esc(f)}">${micon('folder')}<span>${esc(f)}</span>${why ? `<small class="why">${esc(why)}</small>` : ''}</button>`;
  const draw = () => {
    const t = q.value.trim().toLowerCase();
    if (!t) { list.innerHTML = (sug.length ? `<div class="mlabel">Suggested and recent</div>${sug.map((x) => row(x.f, x.why)).join('')}` : '') + `<div class="mlabel">All folders</div>${CHOICES.map((f) => row(f)).join('')}`; return; }
    const words = t.split(/\s+/); const hit = CHOICES.filter((f) => { const l = f.toLowerCase(); return words.every((w) => l.includes(w)); }).sort((a, b2) => (a.toLowerCase().startsWith(t) ? 0 : 1) - (b2.toLowerCase().startsWith(t) ? 0 : 1) || a.length - b2.length).slice(0, 200);
    list.innerHTML = hit.length ? hit.map((f) => row(f)).join('') : '<p class="mempty">No folder has that in its name.</p>';
  };
  draw(); q.oninput = draw;
  list.onclick = (e) => { const r = e.target.closest('[data-f]'); if (!r) return; closeSheet(); chose(r.dataset.f, done); };
}
function chose(f, done) { PH.recent = [f, ...PH.recent.filter((x) => x !== f)].slice(0, 6); try { localStorage.setItem('cs_recent', JSON.stringify(PH.recent)); } catch { /* fine */ } done(f); }
async function moveTo(its, f) {
  haptic(); const ids = its.map((i) => i.id);
  await act(ids, { folder: f, fhq: its.every((i) => i.fhq) ? 1 : 0 }, (x) => (x && x.moved ? `Moved to ${f.split('/').pop()}` : `Sent to ${f.split('/').pop()}`), { url: '/move-to' });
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
      $('#pf_body', b).innerHTML = `<div class="pfpath"><code>${esc(r.path || 'This PC')}</code></div><div class="mlist">${r.parent != null ? `<button class="mrow" data-p="${esc(r.parent)}">${micon('back')}<span>Up</span></button>` : ''}${r.dirs.map((x) => `<button class="mrow" data-p="${esc(x.path)}">${micon('folder')}<span>${esc(x.name)}</span><i class="chev">›</i></button>`).join('') || '<p class="mempty">No folders in here.</p>'}</div>
        <div class="msactions">${r.path ? '<button id="pf_new">New folder</button>' : ''}<span class="grow"></span><button class="pri" id="pf_use" ${r.path ? '' : 'disabled'}>Use this folder</button></div>`;
      $$('[data-p]', b).forEach((x) => (x.onclick = () => draw(x.dataset.p)));
      const nb = $('#pf_new', b); if (nb) nb.onclick = async () => { const n = await askText('New folder', `Inside <code>${esc(cur)}</code>`, ''); if (!n) return; try { const x = await pcApi('/fs/mkdir', { path: cur, name: n }); draw(x.path); } catch (e) { toast(e.message, true); } };
      $('#pf_use', b).onclick = () => fin(cur);
    };
    draw(cur);
  });
}

// =====================================================================================
//  THE PICTURE LISTS (Art, Real life, Unsorted, Tags): Browse's data and actions; a touch grid or masonry
// =====================================================================================
const GV = { cols: 3, rendered: 0, heights: [], layout: '', obs: null };
function gridCols(g) { const w = g.clientWidth || innerWidth; return Math.max(2, Math.round(w / SIZES[MP().size])); }
Object.assign(Browse, {
  mount(el, mode) {
    RV = bstate(mode); this.el = el; this.mode = mode;
    el.innerHTML = `${mode === 'tags' ? '<div class="mtagbar" id="mtagbar"></div>' : ''}<div class="mgrid" id="grid"></div><div class="mbar hidden" id="bulk"></div>`;
    const g = $('#grid'); GV.layout = ''; GV.rendered = 0;
    this.load(true); if (mode === 'tags') this.drawTagBar();
    g.addEventListener('scroll', () => { if (g.scrollTop + g.clientHeight > g.scrollHeight - 1200 && RV.items.length < RV.total && !RV.loading) this.load(false); }, { passive: true });
    gridGestures(g);
    if (GV.obs) GV.obs.disconnect(); GV.obs = new ResizeObserver(() => { if (GV.layout && gridCols(g) !== GV.cols && !GG.pinch) this.draw(true); }); GV.obs.observe(g);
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
    const rate = effRating(it); const dest = destOf(it); const p = MP();
    const ar = p.layout === 'masonry' ? `style="aspect-ratio:${tileAspect(it)}"` : '';
    return `<div class="tile mt ${RV.sel.has(it.id) ? 'sel' : ''} ${it.state} ${PH.vopen && VW.id === it.id ? 'cur' : ''}" data-id="${it.id}" data-kind="${it.kind}" ${ar}><img loading="lazy" decoding="async" draggable="false" src="${thumb(it.id)}" alt="">
      ${rate !== 'general' ? `<i class="mrate r-${rate}"></i>` : ''}${it.kind === 'video' ? `<span class="mdur">${micon('play')}${esc(dur(it.duration) || '')}</span>` : ''}${it.fhq ? '<span class="mfhq">HQ</span>' : ''}
      ${it.state === 'approved' ? '<span class="mst ok">✓</span>' : it.state === 'rejected' ? '<span class="mst bad">✕</span>' : ''}<span class="mck"></span>
      ${p.names && p.layout === 'grid' ? `<span class="mdest">${esc(dest ? dest.split('/').pop() : 'No folder')}</span>` : ''}</div>`;
  },
  refreshTile(it) { const t = $(`#grid .tile[data-id="${it.id}"]`); if (t) t.outerHTML = this.tile(it); if (PH.vopen && VW.id === it.id) vDraw(); },
  // grid: rows of squares; masonry: columns, each picture added to the shortest one (heights from the picture sizes)
  draw(reset) {
    const g = $('#grid'); if (!g) return; const p = MP(); const cols = gridCols(g);
    const st = g.scrollTop;
    if (reset || GV.layout !== p.layout || GV.cols !== cols || !g.querySelector('.tile')) {
      GV.layout = p.layout; GV.cols = cols; GV.rendered = 0; GV.heights = new Array(cols).fill(0);
      g.className = 'mgrid ' + p.layout + (p.names && p.layout === 'grid' ? ' names' : ''); g.style.setProperty('--cols', cols);
      g.innerHTML = p.layout === 'masonry' ? Array.from({ length: cols }, () => '<div class="mcol"></div>').join('') : '';
      if (!RV.items.length) g.insertAdjacentHTML('beforeend', `<div class="mempty big">${this.emptyText()}</div>`);
    }
    const add = RV.items.slice(GV.rendered);
    if (p.layout === 'masonry') { const colsEl = $$('.mcol', g); for (const it of add) { let k = 0; for (let i = 1; i < GV.heights.length; i++) if (GV.heights[i] < GV.heights[k] - 0.01) k = i; colsEl[k].insertAdjacentHTML('beforeend', this.tile(it)); GV.heights[k] += 1 / tileAspect(it); } }
    else g.insertAdjacentHTML('beforeend', add.map((i) => this.tile(i)).join(''));
    GV.rendered = RV.items.length; if (!reset) g.scrollTop = st;
    if (RV.items.length && $('.mempty', g)) $('.mempty', g).remove();
    this.updateCount(); this.bulk(); if (PH.vopen) vMark();
    // a short list that does not fill the screen: load the next page now (there is nothing to scroll)
    if (RV.items.length < RV.total && g.scrollHeight <= g.clientHeight + 200 && !RV.loading) setTimeout(() => this.load(false), 50);
  },
  updateCount() { const c = $('#mt_count'); if (c) c.textContent = `${fmtNum(RV.total)}${RV.cfg.scope === 'new' ? ' to review' : ''}`; },
  paintSel() { $$('#grid .tile').forEach((x) => x.classList.toggle('sel', RV.sel.has(+x.dataset.id))); document.body.classList.toggle('selecting', RV.sel.size > 0); this.bulk(); mTop(); },
  selectAll() { RV.items.forEach((i) => RV.sel.add(i.id)); this.paintSel(); },
  deselectAll() { RV.sel.clear(); this.paintSel(); },
  // the selection bar (bottom): General / NSFW / Very, Reject, Folder, More, Approve
  bulk() {
    const b = $('#bulk'); if (!b) return; const n = RV.sel.size; b.classList.toggle('hidden', !n); document.body.classList.toggle('selecting', n > 0); if (!n) return;
    const cr = this.commonRating(); const isNew = RV.cfg.scope === 'new';
    b.innerHTML = `${rateSegM(cr, false)}<div class="mbtns">${isNew ? `<button class="bad" id="mb_no">${micon('no')}<span>Reject</span></button>` : ''}<button id="mb_folder">${micon('folder')}<span>Folder</span></button><button id="mb_more">${micon('more')}<span>More</span></button>${isNew ? `<button class="ok" id="mb_ok">${micon('ok')}<span>Approve</span></button>` : ''}</div>`;
    const ids = () => [...RV.sel];
    $$('[data-r]', b).forEach((x) => (x.onclick = async () => { haptic(); await this.setRating(ids(), x.dataset.r); this.bulk(); }));
    const on = (id, f) => { const e = $('#' + id); if (e) e.onclick = f; };
    on('mb_ok', async () => { haptic(); await this.approve(); });
    on('mb_no', async () => { haptic(); await act(ids(), { action: 'reject' }, 'Rejected'); });
    on('mb_folder', () => folderSheet(selItems(), (f) => moveTo(selItems(), f)));
    on('mb_more', () => moreSheet(selItems()));
  },
});
const tileAspect = (it) => (it.w && it.h ? Math.max(0.45, Math.min(2.4, it.w / it.h)) : 1);
const rateSegM = (cur, dis) => `<div class="mrates">${[['general', 'General'], ['nsfw', 'NSFW'], ['very', 'Very']].map(([k, l]) => `<button class="r-${k} ${cur === k ? 'on' : ''}" data-r="${k}" ${dis ? 'disabled' : ''}>${l}</button>`).join('')}</div>`;
const pcRemoveIds = Browse.removeIds.bind(Browse);
Browse.removeIds = function (ids) { pcRemoveIds(ids); GV.rendered = RV.items.length; if (MP().layout === 'masonry') this.draw(true); mTop(); };

// ---- touch on the thumbnails: tap opens (or, while selecting, adds / removes); press and hold selects, then drag
//      across more to add them; pinch changes the thumbnail size. Scrolling is the phone's own. ----
// (the moves and the lift are followed on the whole page: a pinch redraws the thumbnails, and the finger's events
//  would otherwise go to thumbnails that are no longer there)
const GG = { st: null, pinch: null, auto: null, g: null };
function gridGestures(g) {
  GG.g = g; GG.st = null; GG.pinch = null;
  g.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) GG.pinch = null;
    if (e.touches.length === 2) { clearTimeout(PH.longT); GG.st = null; const [a, b] = e.touches; GG.pinch = { d0: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), s0: MP().size }; }
  }, { passive: true });
  g.addEventListener('pointerdown', (e) => {
    if (GG.pinch || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const t = e.target.closest('.tile'); if (!t) return; const id = +t.dataset.id;
    const st = GG.st = { x: e.clientX, y: e.clientY, id, long: false, drag: false };
    clearTimeout(PH.longT); PH.longT = setTimeout(() => {
      if (GG.st !== st) return; st.long = true; st.drag = true; haptic();
      st.base = new Set(RV.sel); st.anchor = ggIdx(id); st.cur = st.anchor; st.adding = !RV.sel.has(id); if (st.adding) RV.sel.add(id); else RV.sel.delete(id); RV.last = id; Browse.paintSel();
    }, 420);
  });
  g.addEventListener('contextmenu', (e) => e.preventDefault());
  if (GG.wired) return; GG.wired = true;
  document.addEventListener('touchmove', (e) => {
    if (GG.pinch && e.touches.length === 2) {
      e.preventDefault(); const [a, b] = e.touches; const r = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / GG.pinch.d0;
      const step = r > 1.6 ? 2 : r > 1.22 ? 1 : r < 0.5 ? -2 : r < 0.8 ? -1 : 0; setSize(GG.pinch.s0 + step, true); return;
    }
    if (GG.st && GG.st.drag) e.preventDefault();   // dragging a selection: the list must not scroll under the finger
  }, { passive: false });
  const tend = (e) => { if (e.touches.length < 2) { GG.pinch = null; if (GG.relayout) { GG.relayout = false; Browse.draw(true); } } };
  document.addEventListener('touchend', tend, { passive: true }); document.addEventListener('touchcancel', tend, { passive: true });
  document.addEventListener('pointermove', (e) => {
    const st = GG.st; if (!st) return; const g2 = GG.g;
    if (st.drag) {
      const el = document.elementFromPoint(e.clientX, e.clientY); const t = el && el.closest && el.closest('#grid .tile');
      if (t) { const i = ggIdx(+t.dataset.id); if (i >= 0 && i !== st.cur) { st.cur = i; const [a, b] = [Math.min(st.anchor, i), Math.max(st.anchor, i)]; RV.sel = new Set(st.base); for (let k = a; k <= b; k++) st.adding ? RV.sel.add(RV.items[k].id) : RV.sel.delete(RV.items[k].id); Browse.paintSel(); } }
      // near the top or bottom edge: scroll while selecting
      const r = g2.getBoundingClientRect(); const v = e.clientY > r.bottom - 70 ? 14 : e.clientY < r.top + 50 ? -14 : 0;
      clearInterval(GG.auto); GG.auto = v ? setInterval(() => { g2.scrollTop += v; }, 16) : null;
      return;
    }
    if (Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) { clearTimeout(PH.longT); GG.st = null; }
  });
  const end = (e) => {
    clearTimeout(PH.longT); clearInterval(GG.auto); GG.auto = null; const s = GG.st; GG.st = null;
    if (!s || s.long || e.type === 'pointercancel') return;
    if (RV.sel.size) { RV.sel.has(s.id) ? RV.sel.delete(s.id) : RV.sel.add(s.id); RV.last = s.id; Browse.paintSel(); return; }
    openViewer(s.id);
  };
  document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
}
const ggIdx = (id) => RV.items.findIndex((x) => x.id === id);

// "More": everything else you can do to a selection
function moreSheet(its) {
  if (!its.length) return;
  actionSheet(`${fmtNum(its.length)} selected`, [...actionsFor(its).map((a) => [a.label, a.fn, { icon: a.icon, sub: a.sub, danger: a.danger, more: a.more }]),
    RV.cfg.scope === 'new' && ['Approve everything shown', approveAllShown, { icon: 'check', sub: `All ${fmtNum(RV.total)} matching the filters` }]]);
}
function actionsFor(its) {
  const ids = its.map((i) => i.id); const isNew = its.every((i) => i.status !== 'moved');
  const toReal = its.some((x) => (x.realness || 'art') === 'art'); const fhqOn = its.every((i) => i.fhq);
  return [
    { key: 'look', label: 'Look Up', icon: 'lookup', sub: 'To the Look Up folder', fn: () => Browse.lookUp(ids) },
    isNew && { key: 'fhq', label: fhqOn ? 'Find HQ off' : 'Find HQ', icon: 'fhq', sub: 'Approved files go to Find Higher Quality', fn: () => Browse.toggleFhq(ids), on: fhqOn },
    isNew && { key: 'side', label: toReal ? 'To Real life' : 'To Art', icon: toReal ? 'real' : 'review', sub: 'Wrong side? It moves to the other list', fn: () => Browse.markReal(toReal, ids) },
    { key: 'tag', label: 'Tag again', icon: 'tagagain', fn: () => tagAgainSheet(ids), more: true },
    isNew && its.some((i) => i.state !== 'pending') && { key: 'clear', label: 'Clear choice', icon: 'undo', fn: () => act(ids, { action: 'clearChoice' }, 'Choice cleared') },
    { key: 'undo', label: 'Undo last move', icon: 'undo', fn: () => undoLastMove() },
    { key: 'del', label: 'Delete', icon: 'trash', sub: 'To the Recycle Bin on the PC', danger: true, fn: () => Browse.recycle(ids) },
  ].filter(Boolean);
}
function tagAgainSheet(ids) { const items = tagAgainItems(ids).filter(Array.isArray); actionSheet(ids.length === 1 ? 'Tag again with' : `Tag ${fmtNum(ids.length)} again with`, items.map(([label, fn, o]) => [label, fn, { icon: 'tagagain', sub: o && o.note ? o.note : '' }])); }
async function approveAllShown() {
  if (!(await confirmBox('Approve and move everything shown?', `All ${fmtNum(RV.total)} files matching the current list and filters are moved straight away. Undo puts them back.`, 'Approve &amp; move'))) return;
  try { const r = await api('/suggestion', { filter: Browse.filterBody(), action: 'approve' }); toast(approveMsg(r)); RV.sel.clear(); Browse.load(true); refreshState(); } catch (e) { toast(e.message, true); }
}

// ---- filters and sorting ----
function filterCount() { if (!RV) return 0; return [RV.folder, RV.kind, RV.rating, RV.q, RV.fhq, RV.state].filter(Boolean).length; }
async function openFilter() {
  const c = RV.cfg; let folders = [];
  if (c.lanes) { try { folders = await api('/folders?realm=' + (RV.realm || '')); } catch { folders = []; } }
  const seg = (key, opts) => `<div class="mchips" data-k="${key}">${opts.map(([v, l]) => `<button class="${String(RV[key] || '') === v ? 'on' : ''}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
  const sortOpts = SORTS.map(([g, list]) => `<optgroup label="${esc(g)}">${list.map(([v, l]) => `<option value="${v}" ${RV.sort === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>`).join('');
  const fl = folders.filter((f) => f.folder).sort((a, b) => b.n - a.n);
  const b = sheet(`<div class="msearch">${micon('search')}<input type="search" id="mf_q" placeholder="File name or folder" value="${esc(RV.q || '')}" enterkeyhint="search"></div>
    <div class="mlabel">Sort</div><select id="mf_sort">${sortOpts}</select>
    ${c.realmPick ? `<div class="mlabel">Side</div>${seg('realm', [['art', 'Art'], ['real', 'Real life']])}` : ''}
    <div class="mlabel">Type</div>${seg('kind', [['', 'All'], ['image', 'Pictures'], ['video', 'Videos']])}
    <div class="mlabel">Rating</div>${seg('rating', [['', 'All'], ['general', 'General'], ['nsfw', 'NSFW'], ['very', 'Very']])}
    ${c.scope === 'new' ? `<div class="mlabel">Your choice</div>${seg('state', [['', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']])}` : ''}
    <div class="mlabel">Find higher quality</div>${seg('fhq', [['', 'All'], ['1', 'Marked only']])}
    ${fl.length ? `<div class="mlabel">Folder it goes to</div><div class="mlist"><button class="mrow ${RV.folder ? '' : 'on'}" data-folder="">${micon('review')}<span>All folders</span></button>${fl.slice(0, 300).map((f) => `<button class="mrow ${RV.folder === f.folder ? 'on' : ''}" data-folder="${esc(f.folder)}">${micon('folder')}<span>${esc(f.folder)}</span><small class="why">${fmtNum(f.n)}</small></button>`).join('')}</div>` : ''}
    <div class="msactions"><button id="mf_reset">Clear</button><span class="grow"></span><button class="pri" id="mf_done">Show ${RV.total != null ? fmtNum(RV.total) : ''}</button></div>`, { title: 'Filter and sort', tall: true });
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
    <div class="msearch">${micon('search')}<input type="search" id="mt_q" placeholder="Find a tag" value="${esc(RV.tq || '')}" enterkeyhint="search"></div><div class="mhint">Tap a tag to show pictures with it; ✕ shows pictures without it.</div><div class="mlist" id="mt_list"></div>`, { title: 'Tags', tall: true, onClose: () => Browse.drawTagBar() });
  const load = async () => {
    let r; try { r = await api('/tags?' + Browse.query(0, { tq: RV.tq, limit: 300 })); } catch (e) { return; }
    const list = $('#mt_list', b); if (!list) return; const tags = r.tags || r || [];
    list.innerHTML = tags.map((t) => { const n = t.tag || t[0]; const k = t.n ?? t[1]; const on = RV.tinc.includes(n) ? 'inc' : RV.texc.includes(n) ? 'exc' : ''; return `<div class="mrow tagrow ${on}" data-t="${esc(n)}"><span>${esc(n)}</span><small class="why">${k != null ? fmtNum(k) : ''}</small><button class="ghost" data-x="${esc(n)}" aria-label="Without this tag">✕</button></div>`; }).join('') || '<p class="mempty">No tags match.</p>';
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
//  THE VIEWER: full screen (over the camera cut-out); swipe sideways for the next one, up for the details,
//  down to close; pinch or double-tap to zoom; tap to hide the buttons. Unfolded, it sits beside the thumbnails.
// =====================================================================================
const MV = { s: 1, x: 0, y: 0 };
vIt = function () { return RV.items[VW.idx]; };
viewerOpen = function () { return PH.vopen; };
openViewer = async function (id) {
  const i = RV.items.findIndex((x) => x.id === id); if (i < 0) return;
  VW.idx = i; VW.id = id; const v = $('#mviewer');
  if (!PH.vopen) {
    v.className = ''; v.innerHTML = `<div class="mvstage" id="mv_stage"><div class="mvslide" id="mv_slide"></div></div>
      <div class="mvtop"><button class="mic" id="mv_close" aria-label="Close">${micon('back')}</button><span class="mvpos" id="mv_pos"></span><span class="grow"></span><button class="mic mvexp" id="mv_exp" aria-label="Full screen">${micon('full')}</button></div>
      <div class="mvbot" id="mv_bot"><div class="mvvid" id="mv_vid"></div>
        <button class="mvdest" id="mv_dest"></button>
        <div class="mvrow"><div id="mv_rate"></div><span class="grow"></span><button class="mic mvno" id="mv_no" aria-label="Reject">${micon('no')}</button><button class="mvok" id="mv_ok">${micon('ok')}<span>Approve</span></button></div>
        <button class="mvhandle" id="mv_up" aria-label="Details">${micon('up')}<span>Details</span></button></div>
      <div class="mvpanel" id="mv_panel"><div class="msgrab"></div><div class="mvpbody" id="mv_pbody"></div></div>`;
    v.classList.remove('hidden'); PH.vopen = true; PH.panel = false; document.body.classList.add('vopen'); mPush();
    if (!wide()) native('immersive', true);
    $('#mv_close').onclick = closeViewerNow;
    $('#mv_exp').onclick = () => { v.classList.toggle('vfull'); native('immersive', v.classList.contains('vfull') || MP().full); $('#mv_exp').innerHTML = micon(v.classList.contains('vfull') ? 'unfull' : 'full'); };
    $('#mv_dest').onclick = () => { const it = vIt(); if (it) folderSheet([it], (f) => moveTo([it], f)); };
    $('#mv_up').onclick = () => vPanel(true);
    $('#mv_ok').onclick = () => vAct(async (it) => { haptic(); await Browse.approve([it.id]); });
    $('#mv_no').onclick = () => vAct(async (it) => { haptic(); await act([it.id], { action: 'reject' }, 'Rejected'); vStep(1); });
    vGestures($('#mv_stage'));
    dragToClose($('#mv_panel'), 'down', () => vPanel(false), () => $('#mv_pbody').scrollTop <= 0);
  }
  vDraw(true); vMark();
};
closeViewerNow = function () {
  const v = $('#mviewer'); const m = $('#mv_media'); if (m && m.pause) { m.pause(); m.removeAttribute('src'); try { m.load(); } catch { /* gone */ } }
  v.classList.add('hidden'); v.innerHTML = ''; PH.vopen = false; PH.panel = false; VW.id = null; document.body.classList.remove('vopen'); vMark();
  native('immersive', MP().full);
};
closeViewer = closeViewerNow;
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
function vMark() { $$('#grid .tile.cur').forEach((t) => t.classList.remove('cur')); if (!PH.vopen) return; const t = $(`#grid .tile[data-id="${VW.id}"]`); if (t) { t.classList.add('cur'); if (wide()) t.scrollIntoView({ block: 'nearest' }); } }
function vPanel(on) { PH.panel = on; const v = $('#mviewer'); v.classList.toggle('panel', on); if (on) { v.classList.remove('bare'); vDetails(); mPush(); } }
function vDraw(fresh) {
  const it = vIt(); if (!it) return closeViewerNow();
  $('#mv_pos').textContent = `${fmtNum(VW.idx + 1)} of ${fmtNum(RV.total)}`;
  const moved = it.status === 'moved'; const r = effRating(it); const dest = destOf(it);
  $('#mv_dest').innerHTML = `${micon('folder')}<span>${esc(dest || 'Choose a folder')}</span>${it.fhq ? '<i class="mtag acc">HQ</i>' : ''}${it.state === 'approved' ? '<i class="mtag ok">approved</i>' : it.state === 'rejected' ? '<i class="mtag bad">rejected</i>' : ''}${it.score != null && !moved && !it.userFolder ? `<small>${Math.round(it.score * 100)}%</small>` : ''}`;
  $('#mv_rate').innerHTML = rateSegM(r, moved);
  $$('#mv_rate [data-r]').forEach((x) => (x.onclick = async () => { haptic(); const cur = vIt(); if (cur) await act([cur.id], { action: 'setRating', rating: x.dataset.r }, null); }));
  const showDecide = RV.cfg.scope === 'new' && !moved; $('#mv_ok').style.display = $('#mv_no').style.display = showDecide ? '' : 'none';
  if (PH.panel) vDetails();
  if (!fresh) return;
  MV.s = 1; MV.x = 0; MV.y = 0;
  const sl = $('#mv_slide'); const old = $('#mv_media'); if (old && old.pause) { old.pause(); old.removeAttribute('src'); }
  sl.style.transform = ''; sl.innerHTML = it.kind === 'video'
    ? `<video id="mv_media" src="${fileUrl(it.id)}" playsinline preload="metadata" autoplay loop poster="${thumb(it.id)}"></video>`
    : `<img id="mv_media" src="${fileUrl(it.id)}" alt="" draggable="false">`;
  const m = $('#mv_media'); $('#mviewer').classList.toggle('isvid', it.kind === 'video');
  if (m.tagName === 'VIDEO') vVideo(m); else $('#mv_vid').innerHTML = '';
  for (const k of [1, 2, -1]) { const n = RV.items[VW.idx + k]; if (n && n.kind !== 'video') { const im = new Image(); im.src = fileUrl(n.id); } }
}
// video controls in the bottom panel (the phone's own controls would sit under the buttons)
function vVideo(m) {
  m.volume = PREFS.volume ?? 0.6; m.muted = !!PREFS.muted;
  const box = $('#mv_vid'); box.innerHTML = `<button class="mic" id="vv_play">${micon('pause')}</button><span class="vt" id="vv_t">0:00</span><input type="range" id="vv_seek" min="0" max="1000" value="0"><span class="vt" id="vv_d"></span><button class="mic" id="vv_mute">${micon(m.muted ? 'mute' : 'vol')}</button>`;
  const seek = $('#vv_seek', box), tEl = $('#vv_t', box), dEl = $('#vv_d', box), pEl = $('#vv_play', box), mEl = $('#vv_mute', box);
  m.addEventListener('timeupdate', () => { if (!seek.dataset.drag) seek.value = m.duration ? (m.currentTime / m.duration) * 1000 : 0; tEl.textContent = dur(m.currentTime) || '0:00'; });
  m.addEventListener('loadedmetadata', () => { dEl.textContent = dur(m.duration); });
  m.addEventListener('play', () => (pEl.innerHTML = micon('pause'))); m.addEventListener('pause', () => (pEl.innerHTML = micon('play')));
  pEl.onclick = () => (m.paused ? m.play() : m.pause());
  mEl.onclick = () => { m.muted = !m.muted; PREFS.muted = m.muted; savePrefs(); mEl.innerHTML = micon(m.muted ? 'mute' : 'vol'); };
  seek.oninput = () => { seek.dataset.drag = 1; if (m.duration) m.currentTime = (seek.value / 1000) * m.duration; };
  seek.onchange = () => { delete seek.dataset.drag; };
}
// the details (swipe up): where it goes (with the other suggestions, one tap to move there), every action, the file, its tags
async function vDetails() {
  const it = vIt(); const b = $('#mv_pbody'); if (!it || !b) return;
  const dest = destOf(it); const alts = (it.alt || []).filter((a) => a.folder && a.folder !== dest).slice(0, 6);
  b.innerHTML = `<div class="mvsec"><div class="mlabel">Goes to</div><button class="mrow" id="vd_folder">${micon('folder')}<span>${esc(dest || 'Choose a folder')}${it.reason ? `<small>${esc(it.reason)}</small>` : ''}</span><i class="chev">›</i></button>
      ${alts.length ? `<div class="mlabel">Or one of these</div><div class="mchips alts">${alts.map((a) => `<button data-f="${esc(a.folder)}">${esc(a.folder.split('/').pop())}${a.score != null ? `<em>${Math.round(a.score * 100)}%</em>` : ''}</button>`).join('')}</div>` : ''}</div>
    <div class="mvsec"><div class="mactgrid">${actionsFor([it]).map((a) => `<button data-a="${a.key}" class="${a.danger ? 'dg' : ''} ${a.on ? 'on' : ''}">${micon(a.icon)}<span>${esc(a.label)}</span></button>`).join('')}</div></div>
    <div class="mvsec minfo"><div class="kv"><span>File</span><b>${esc(it.name)}</b></div>
      <div class="kv"><span>Size</span><b>${it.w ? `${it.w} × ${it.h}` : ''}${it.size ? ` · ${fmtSize(it.size)}` : ''}${it.kind === 'video' && it.duration ? ' · ' + dur(it.duration) : ''}</b></div>
      <div class="kv"><span>Where</span><code>${esc(it.path)}</code></div>${it.series ? `<div class="kv"><span>Series</span><b>${esc(it.series)}</b></div>` : ''}</div>
    <div class="mvsec"><div class="mlabel">Tags</div><div class="ttabs" id="mi_tabs"></div><div class="tags" id="mi_tags"><span class="mhint">Loading…</span></div></div>`;
  $('#vd_folder', b).onclick = () => folderSheet([it], (f) => moveTo([it], f));
  $$('.alts [data-f]', b).forEach((x) => (x.onclick = () => chose(x.dataset.f, (f) => moveTo([it], f))));
  const acts = actionsFor([it]); $$('[data-a]', b).forEach((x) => (x.onclick = () => { const a = acts.find((y) => y.key === x.dataset.a); if (a) a.fn(); }));
  let r; try { r = await api('/tags/file?id=' + it.id); } catch (e) { const t = $('#mi_tags', b); if (t) t.textContent = e.message; return; }
  if (VW.id !== it.id) return; const sets = r.sets || []; const tg = $('#mi_tags', b); if (!tg) return;
  if (!sets.length) { tg.innerHTML = '<span class="mhint">No tags yet.</span>'; return; }
  const show = (i) => { $$('#mi_tabs .tab', b).forEach((t, j) => t.classList.toggle('on', i === j)); tg.innerHTML = sets[i].tags.map((t) => `<span class="tg c${t.cat || 0}">${esc(t.tag)} <i>${Math.round(t.conf * 100)}</i></span>`).join('') || '<span class="mhint">None.</span>'; };
  $('#mi_tabs', b).innerHTML = sets.map((x, i) => `<button class="tab" data-i="${i}">${esc(x.src === '' ? `Sorting (${tagSrcName(r.sortTagger || '')})` : tagSrcName(x.src))}</button>`).join('');
  $$('#mi_tabs .tab', b).forEach((t) => (t.onclick = () => show(+t.dataset.i))); show(0);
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
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { stage.setPointerCapture(e.pointerId); } catch { /* fine */ }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; g = { pinch: true, d0: Math.hypot(a.x - b.x, a.y - b.y), s0: MV.s }; }
    else g = { x0: e.clientX, y0: e.clientY, mx: MV.x, my: MV.y, t: Date.now(), dx: 0, dy: 0, axis: null };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId) || !g) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.pinch && pts.size === 2) { const [a, b] = [...pts.values()]; vZoom(g.s0 * (Math.hypot(a.x - b.x, a.y - b.y) / g.d0), (a.x + b.x) / 2, (a.y + b.y) / 2); return; }
    g.dx = e.clientX - g.x0; g.dy = e.clientY - g.y0;
    if (MV.s > 1) { MV.x = g.mx + g.dx; MV.y = g.my + g.dy; const m = $('#mv_media'); if (m) m.style.transform = `translate(${MV.x}px,${MV.y}px) scale(${MV.s})`; return; }
    if (!g.axis && Math.hypot(g.dx, g.dy) > 10) g.axis = Math.abs(g.dx) > Math.abs(g.dy) ? 'x' : 'y';
    const sl = $('#mv_slide');
    if (g.axis === 'x' && !PH.panel) sl.style.transform = `translateX(${g.dx}px)`;
    else if (g.axis === 'y' && g.dy > 0) sl.style.transform = `translateY(${g.dy * 0.7}px) scale(${1 - Math.min(0.25, g.dy / 1400)})`;
    else if (g.axis === 'y' && g.dy < 0 && !PH.panel) sl.style.transform = `translateY(${g.dy * 0.35}px)`;
  });
  const end = (e) => {
    pts.delete(e.pointerId); if (!g) return; const gg = g; if (pts.size) { if (gg.pinch) g = null; return; } g = null;
    if (gg.pinch) return;
    const sl = $('#mv_slide'); const w = stage.clientWidth; const fast = Date.now() - gg.t < 260;
    const reset = () => { sl.style.transition = 'transform .18s'; sl.style.transform = ''; setTimeout(() => (sl.style.transition = ''), 200); };
    if (MV.s === 1 && gg.axis === 'x' && !PH.panel && (Math.abs(gg.dx) > w * 0.2 || (fast && Math.abs(gg.dx) > 40))) {
      const d = gg.dx < 0 ? 1 : -1; const n = VW.idx + d;
      if (n < 0 || (n >= RV.items.length && RV.items.length >= RV.total)) { reset(); return vStep(d); }
      sl.style.transition = 'transform .15s ease-in'; sl.style.transform = `translateX(${d > 0 ? -w : w}px)`;
      setTimeout(() => { sl.style.transition = 'none'; vStep(d); sl.style.transform = `translateX(${d > 0 ? w * 0.35 : -w * 0.35}px)`; requestAnimationFrame(() => { sl.style.transition = 'transform .16s ease-out'; sl.style.transform = ''; setTimeout(() => (sl.style.transition = ''), 180); }); }, 140);
      return;
    }
    if (MV.s === 1 && gg.axis === 'y') {
      if (gg.dy < -50 || (fast && gg.dy < -25)) { reset(); return vPanel(true); }                      // swipe up: details
      if (gg.dy > 50 && PH.panel) { reset(); return vPanel(false); }                                   // swipe down: details away
      if (gg.dy > 120 || (fast && gg.dy > 60)) { sl.style.transform = ''; return closeViewerNow(); }  // pull down: close
    }
    reset();
    if (Math.abs(gg.dx) < 8 && Math.abs(gg.dy) < 8) {
      const now = Date.now(); const m = $('#mv_media');
      if (PH.panel) return vPanel(false);
      if (now - lastTap < 280 && m && m.tagName !== 'VIDEO') { lastTap = 0; clearTimeout(PH.tapT); vZoom(MV.s > 1 ? 1 : 2.5, e.clientX, e.clientY); return; }
      lastTap = now; clearTimeout(PH.tapT); PH.tapT = setTimeout(() => $('#mviewer').classList.toggle('bare'), m && m.tagName !== 'VIDEO' ? 290 : 0);
    }
  };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
}

// =====================================================================================
//  BACK: closes what is open, one step at a time (the phone's back gesture, and the browser's)
// =====================================================================================
function lookNote() {
  const v = $('#view'); if (!v || $('#mlooknote', v)) return;
  v.insertAdjacentHTML('afterbegin', '<div class="mnote" id="mlooknote"><b>This phone\'s look.</b> Colours, fonts and sizes changed here are this phone\'s own; the PC keeps its own look.</div>');
}
function mBack() { if (mClose()) return true; if (curRoute() !== 'review') { location.hash = '#review'; return true; } return false; }
function mClose() {
  if (!$('#modal').classList.contains('hidden')) { closeModal(); return true; }
  if (PH.sheet) { closeSheet(); return true; }
  if (PH.vopen) { if (MV.s > 1) { vZoom(1, 0, 0); return true; } if (PH.panel) { vPanel(false); return true; } closeViewerNow(); return true; }
  if (PH.drawer) { closeDrawer(); return true; }
  if (!$('#logdrawer').classList.contains('hidden')) { Log.close ? Log.close() : Log.toggle(); return true; }
  if (RV && RV.sel && RV.sel.size && views[curRoute()] && views[curRoute()].browse) { Browse.deselectAll(); return true; }
  return false;
}
window.mBack = mBack;
window.addEventListener('hashchange', () => { if (PH.vopen) closeViewerNow(); if (PH.sheet) closeSheet(); }, true);
const pcRoute = route;
route = function (soft) { pcRoute(soft); mTop(); if (curRoute() === 'look') lookNote(); document.body.classList.toggle('isbrowse', !!(views[curRoute()] || {}).browse); const v = $('#view'); if (v && !soft) v.scrollTop = 0; };
const pcUpdateNav = typeof updateNavBadges === 'function' ? updateNavBadges : () => {};
updateNavBadges = function () { pcUpdateNav(); if (!(RV && RV.sel && RV.sel.size)) mTop(); };
addEventListener('resize', () => { const w = wide(); if (w !== document.body.classList.contains('wide')) { document.body.classList.toggle('wide', w); if (PH.vopen) native('immersive', !w || MP().full || $('#mviewer').classList.contains('vfull')); } });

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
// this phone app's version (null when the phone screens are opened in a plain browser; phone apps before 1.8.3 could not say, and were 1.8.2 at most)
function phoneAppVersion() { if (!window.CSPhone) return null; try { return CSPhone.appVersion ? String(CSPhone.appVersion()) : '1.8.2'; } catch { return '1.8.2'; } }
(async () => {
  document.body.classList.toggle('wide', wide());
  try { const h = await (await fetch('/phone/hello')).json(); PH.pc = h.name; if (!h.paired) return showPair(false); } catch { /* opened from the PC itself (testing): no pairing */ }
  try { const u = await api('/ui'); if (u && typeof u === 'object') PREFS = { ...PREFS, ...u, show: { ...PREFS.show, ...(u.show || {}) } }; } catch { /* defaults */ }
  await loadLook(); applySizes(); setFull(MP().full);
  await refreshState(); await loadChoices(); connectEvents(); Status.draw(); if (S.job) { Status.job({ running: true, name: S.job }); showProgress(S.progress); }
  if (!location.hash) location.hash = '#review';
  route(); setInterval(refreshState, 20000);
  setTimeout(() => checkUpdates(), 2500); setInterval(() => checkUpdates(), 12 * 3600 * 1000);
})();
