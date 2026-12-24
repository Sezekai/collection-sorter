// =====================================================================================
//  UPDATES FROM INSIDE THE APP  (app-standards updates/UPDATES.md, kit 1)
//  PC app: the engine downloads and checks the release as a job (status bar), then Restart now / When I quit.
//  Phone app: the phone downloads its own APK (MainActivity.kt), checks it and opens Android's installer.
//  Checked a few seconds after start and twice a day; Settings → About shows everything any time.
// =====================================================================================
const UPD = { s: null, poll: null, apk: null };
const phoneSelfUpdate = () => !!(window.CSPhone && CSPhone.apkDownload);
function verNewer(a, b) { const p = (v) => String(v || '').replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0); const x = p(a), y = p(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; }
const myPhoneVersion = () => (typeof phoneAppVersion === 'function' ? phoneAppVersion() : null);

async function checkUpdates(force) {
  try { UPD.s = await api('/version?' + (force ? 'force=1&' : '') + 't=' + Date.now()); } catch { return null; }
  const s = UPD.s;
  if (s.notice) { toast(s.notice.text, s.notice.ok ? 'info' : true); api('/update/seen', {}).catch(() => {}); }
  const pv = myPhoneVersion();   // "Updated to X" for the phone app too
  if (pv) { let last = ''; try { last = localStorage.getItem('cs_phone_last') || ''; localStorage.setItem('cs_phone_last', pv); } catch { /* fine */ } if (last && verNewer(pv, last)) toast(`Phone app updated to ${pv}.`, 'info'); }
  if (s.state === 'downloading') watchDownload();
  updateBanner(); updateVersionText(); if (typeof Status !== 'undefined') Status.draw();
  if (typeof window.onUpdateInfo === 'function') window.onUpdateInfo(s);
  return s;
}
// the download page in the browser (for copies that can't update themselves)
function openDownloadPage(url) { const u = url || (UPD.s && UPD.s.page) || 'https://github.com/Sezekai/collection-sorter/releases/latest'; if (window.CSPhone) { if (CSPhone.openUrl) CSPhone.openUrl(u); else location.href = u; } else window.open(u, '_blank'); }
// which apps are older than the newest release: the PC app, and on the phone the phone app
function updatesDue() {
  const s = UPD.s; if (!s || !s.latest) return []; const out = [];
  if (s.update) out.push({ who: 'pc', label: 'PC app', from: s.current });
  const v = myPhoneVersion(); if (v && s.apk && verNewer(s.latest, v)) out.push({ who: 'phone', label: 'phone app', from: v });
  return out;
}

// ---- the start-up message ----
function updateBanner() {
  const s = UPD.s; const due = updatesDue(); let b = $('#updbar');
  let later = ''; try { later = localStorage.getItem('cs_upd_later') || ''; } catch { /* fine */ }
  const ready = s && s.state === 'ready';
  if ((!due.length && !ready) || (!ready && later === s.latest) || (s && s.state === 'downloading')) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('div'); b.id = 'updbar'; document.body.appendChild(b); }
  b.innerHTML = ready
    ? `<div class="ut"><b>Update ${esc(s.readyVersion)} is ready</b><span>Downloaded and checked</span></div><button class="pri sm" id="upd_go">Install</button><button class="ghost sm" id="upd_x" aria-label="Later">✕</button>`
    : `<div class="ut"><b>Update available: ${esc(s.latest)}</b><span>${due.map((d) => `${esc(d.label)} ${esc(d.from)}`).join(' · ')} is older</span></div><button class="pri sm" id="upd_go">Update</button><button class="ghost sm" id="upd_x" title="Not now (until the next version)" aria-label="Not now">✕</button>`;
  $('#upd_go').onclick = () => { if (ready) return readyBox(); if (due.length === 1) return askUpdate(due[0].who); location.hash = '#settings/about'; };
  $('#upd_x').onclick = () => { if (!ready) { try { localStorage.setItem('cs_upd_later', s.latest); } catch { /* fine */ } } b.remove(); };
}
function updateVersionText() {
  const e = $('#navver'); if (!e) return; const s = UPD.s; const pv = myPhoneVersion();
  const cur = s ? s.current : (S.appVersion || ''); const due = updatesDue().length > 0 || (s && s.state === 'ready');
  e.textContent = (pv != null ? `PC v${cur || '?'} · phone v${pv || '?'}` : cur ? `v${cur}` : '') + (due ? ' · update available' : '');
  e.classList.toggle('upd', !!due);
}
// the status-bar chip (PC and phone): "Update X" or "Update ready"
function updateChip() {
  const s = UPD.s; if (!s || s.state === 'downloading') return null;
  const ready = s.state === 'ready'; if (!ready && !updatesDue().length) return null;
  const c = document.createElement('button'); c.className = 'updchip'; c.id = 'sb_upd';
  c.textContent = ready ? `Update ${s.readyVersion} ready` : `Update ${s.latest}`;
  c.title = ready ? 'Install the downloaded update' : 'A newer version is out';
  c.onclick = () => { if (ready) return readyBox(); const d = updatesDue(); if (d.length === 1) askUpdate(d[0].who); else location.hash = '#settings/about'; };
  return c;
}

// ---- the progress display: bar, %, MB of MB, speed, time taken and left, Stop ----
function progressHtml(got, total, elapsedS, rate, leftS, stopId) {
  const pct = total ? Math.min(100, Math.floor((got / total) * 100)) : null;
  return `<div class="updprog"><div class="row" style="justify-content:space-between"><b>${pct != null ? pct + '%' : 'Starting…'}</b><span class="small muted">${fmtSize(got || 0)}${total ? ' of ' + fmtSize(total) : ''}${rate ? ` · ${(rate / 1e6).toFixed(1)} MB/s` : ''}</span></div>
    <span class="sbar"><i style="width:${pct || 0}%"></i></span>
    <div class="row" style="justify-content:space-between"><span class="small muted">${hms(elapsedS || 0)} elapsed${leftS != null ? ` · about ${hms(leftS)} left` : rate ? '' : ' · working out time left…'}</span>${stopId ? `<button class="sm" id="${stopId}">Stop</button>` : ''}</div></div>`;
}

// ---- PC app: ask, download (a job), then Restart now / When I quit ----
function notesHtml(s) { return s.notes ? `<div class="updnotes"><div class="small faint">What's new</div><pre>${esc(s.notes)}</pre></div>` : ''; }
async function askUpdate(who) {
  const s = UPD.s || await checkUpdates(); if (!s || !s.latest) return toast('Could not ask GitHub about updates just now.', true);
  if (who === 'phone') return askPhoneUpdate();
  const when = s.published ? new Date(s.published).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '';
  if (s.canUpdate) {
    modal(`<h1>Update to ${esc(s.latest)}</h1><p>${esc(s.canUpdate)}</p>${notesHtml(s)}<div class="acts"><button class="ghost" id="u_no">Close</button><button class="pri" id="u_page">Open the download page</button></div>`);
    $('#u_no').onclick = closeModal; $('#u_page').onclick = () => { closeModal(); openDownloadPage(); }; return;
  }
  modal(`<h1>Update the PC app to ${esc(s.latest)}</h1><p class="muted">You have ${esc(s.current)}. The download is ${s.zip ? fmtSize(s.zip.size) : 'about 200 MB'}${when ? `, released ${esc(when)}` : ''}.</p>${notesHtml(s)}
    <p class="small muted">It downloads with the progress in the status bar, and you can stop it. Nothing changes until you choose <b>Restart now</b> or <b>When I quit</b>. Your settings, models and everything it has learned stay.</p>
    <div class="acts"><button class="ghost" id="u_no">Not now</button><button class="pri" id="u_yes">Download</button></div>`);
  $('#u_no').onclick = closeModal;
  $('#u_yes').onclick = async () => { closeModal(); try { await api('/update/download', {}); UPD.s.state = 'downloading'; updateBanner(); watchDownload(); } catch (e) { toast(e.message, true); } };
}
function watchDownload() {
  if (UPD.poll) return;
  UPD.poll = setInterval(async () => {
    let s; try { s = await api('/version?t=' + Date.now()); } catch { return; }
    UPD.s = s; if (typeof window.onUpdateInfo === 'function') window.onUpdateInfo(s);
    if (s.state === 'downloading') return;
    clearInterval(UPD.poll); UPD.poll = null; updateBanner(); updateVersionText(); if (typeof Status !== 'undefined') Status.draw();
    if (s.state === 'ready') readyBox(); else if (s.updateError) toast(s.updateError, true);
  }, 1000);
}
function readyBox() {
  const s = UPD.s; if (!s || s.state !== 'ready') return;
  const busy = S.job ? `<p class="small warn">${esc((S.jobLabel || S.job))} is running: Restart now stops it first (finished work is kept).</p>` : '';
  const phone = !!window.CSPhone || document.body.classList.contains('phone');
  modal(`<h1>Update ${esc(s.readyVersion)} is ready</h1><p class="muted">It's downloaded and checked. <b>Restart now</b> closes Collection Sorter on the PC, puts the new version in place of the App folder and opens it again. <b>When I quit</b> does the same the next time you quit it.</p>${busy}
    ${phone ? '<p class="small muted">This page reconnects by itself when the PC app is back.</p>' : ''}
    <div class="acts"><button class="ghost" id="u_later">When I quit</button><button class="pri" id="u_now">Restart now</button></div>`);
  $('#u_later').onclick = async () => { try { await api('/update/install', { when: 'quit' }); closeModal(); toast('The update goes in when you quit Collection Sorter.', 'info'); } catch (e) { toast(e.message, true); } };
  $('#u_now').onclick = async () => {
    $('#u_now').disabled = true; $('#u_now').textContent = 'Stopping work and closing…';
    try { await api('/update/install', { when: 'now' }); modal(`<h1>Updating to ${esc(s.readyVersion)}…</h1><p class="muted">Collection Sorter closes, swaps in the new version and opens again. This takes a few seconds.</p>`); }
    catch (e) { closeModal(); toast(e.message, true); }
  };
}

// ---- phone app: download the APK here, check it, open Android's installer ----
function askPhoneUpdate() {
  const s = UPD.s; const a = s && s.apk;
  if (!a) return toast(`Release ${s ? s.latest : ''} has no phone app.`, true);
  if (!phoneSelfUpdate()) {   // phone apps before 1.9.0 can't do this: once by hand
    modal(`<h1>Update the phone app to ${esc(s.latest)}</h1><p>This phone app can't update itself yet. Open the download page, download <b>${esc(a.name)}</b> and install it over this one. After that, updates happen here.</p><div class="acts"><button class="ghost" id="u_no">Close</button><button class="pri" id="u_page">Open the download page</button></div>`);
    $('#u_no').onclick = closeModal; $('#u_page').onclick = () => { closeModal(); openDownloadPage(); }; return;
  }
  modal(`<h1>Update the phone app to ${esc(s.latest)}</h1><p class="muted">You have ${esc(myPhoneVersion() || '?')}. The download is ${fmtSize(a.size)}.</p>${notesHtml(s)}
    <p class="small muted">It downloads to this phone and is checked, then Android's installer opens. The first time, Android asks you to allow installing from Collection Sorter.</p>
    <div class="acts"><button class="ghost" id="u_no">Not now</button><button class="pri" id="u_yes">Download</button></div>`);
  $('#u_no').onclick = closeModal;
  $('#u_yes').onclick = () => { UPD.apk = { state: 'downloading', got: 0, total: a.size, elapsedMs: 0 }; apkBox(); CSPhone.apkDownload(a.url, a.size, a.sha256 || '', s.latest); };
}
// MainActivity.kt calls this while it downloads: {state: downloading|ready|error|cancelled, got, total, elapsedMs, bytesPerSec, leftMs, message}
window.apkProgress = (json) => { try { UPD.apk = typeof json === 'string' ? JSON.parse(json) : json; } catch { return; } apkBox(); };
function apkBox() {
  const p = UPD.apk; if (!p) return; const v = (UPD.s && UPD.s.latest) || '';
  let html;
  if (p.state === 'downloading') html = `<h1>Downloading the phone app ${esc(v)}</h1>${progressHtml(p.got, p.total, (p.elapsedMs || 0) / 1000, p.bytesPerSec, p.leftMs != null ? p.leftMs / 1000 : null, 'apk_stop')}`;
  else if (p.state === 'ready') html = `<h1>Phone app ${esc(v)} is ready</h1><p class="muted">Downloaded and checked. Install opens Android's installer.</p>${p.message ? `<p class="small warn">${esc(p.message)}</p>` : ''}<div class="acts"><button class="ghost" id="apk_close">Later</button><button class="pri" id="apk_install">Install</button></div>`;
  else html = `<h1>${p.state === 'cancelled' ? 'Stopped' : 'The download didn\'t work'}</h1><p>${esc(p.message || 'Stopped. Nothing was changed.')}</p><div class="acts"><button class="pri" id="apk_close">Close</button></div>`;
  const m = $('#modal'); if (m && !m.classList.contains('hidden') && m.querySelector('.apkbox')) m.querySelector('.apkbox').innerHTML = html; else modal(`<div class="apkbox">${html}</div>`);
  const on = (id, f) => { const e = $('#' + id); if (e) e.onclick = f; };
  on('apk_stop', () => CSPhone.apkCancel());
  on('apk_close', closeModal);
  on('apk_install', () => {
    const r = String(CSPhone.apkInstall() || '');
    if (r === 'permission') { UPD.apk = { ...p, message: 'Android needs your permission first: turn on "Allow from this source" for Collection Sorter, then come back and press Install again.' }; apkBox(); }
    else if (r && r !== 'ok') { UPD.apk = { ...p, message: r }; apkBox(); }
    else closeModal();
  });
}
