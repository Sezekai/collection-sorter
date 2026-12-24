'use strict';
// Updates from inside the app (app-standards updates/UPDATES.md, kit 1.2).
//  - Is there a newer version? Asks GitHub for the latest release (at most once an hour; "Check now" asks again).
//  - Update: downloads the Windows zip as a job in the queue (bar, %, MB, speed, time taken and left, Stop), checks
//    its size, SHA-256 and app-info.json, and unpacks it beside the App folder (app/app-updater.js, the kit's file).
//  - Restart now / When I quit: the window process starts the new release's apply-update.ps1 and quits normally;
//    the script swaps the App folder and opens the app again.
//  - Next start: "Updated to X", or why the update failed; a minute later the old program folder is tidied away.
// The phone app downloads its own APK (MainActivity.kt); this only tells it which file and checksum.
const fs = require('fs');
const path = require('path');
const { AppUpdater } = require('../app/app-updater');
const log = require('./util').log;

const REPO = 'Sezekai/collection-sorter';
const PAGE = `https://github.com/${REPO}/releases/latest`;
const PKG_VERSION = require('../package.json').version;
// the version this copy is: CS_PRETEND_VERSION (tests), else what the window process says ("dev" when run from source)
const CURRENT = process.env.CS_PRETEND_VERSION || process.env.CS_APP_VERSION || PKG_VERSION;
let cache = null;   // { t, data }
const st = { state: 'idle', version: null, error: '', notice: null };   // idle | downloading | ready | installing
let upd = null;
function updater() {
  if (!upd) upd = new AppUpdater({ appName: 'Collection Sorter', repo: REPO, current: CURRENT, api: process.env.CS_UPDATE_API || undefined,
    appFolder: process.env.CS_APP_FOLDER || undefined, exeName: process.env.CS_APP_EXE || undefined, log: (m) => log(m) });
  return upd;
}

const parts = (v) => String(v || '').replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
function newer(a, b) { if (!a || b === 'dev') return false; const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i]; } return false; }   // is a newer than b?
const firstLines = (t) => String(t || '').replace(/\r/g, '').split('\n').map((l) => l.trim().replace(/^#+\s*/, '').replace(/\*\*|__|`/g, '')).filter(Boolean).slice(0, 8).join('\n').slice(0, 900);

async function latest(force) {
  if (!force && cache && Date.now() - cache.t < 60 * 60 * 1000) return cache.data;
  try {
    const r = await fetch(process.env.CS_UPDATE_API || `https://api.github.com/repos/${REPO}/releases/latest`, { headers: { 'user-agent': 'collection-sorter', accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const j = await r.json();
    const asset = (re) => { const a = (j.assets || []).find((x) => re.test(x.name)); const d = String((a && a.digest) || ''); return a ? { name: a.name, url: a.browser_download_url, size: a.size, sha256: d.startsWith('sha256:') ? d.slice(7).toLowerCase() : null } : null; };
    const data = { version: String(j.tag_name || '').replace(/^v/i, ''), error: '', page: j.html_url || PAGE, published: j.published_at || null, notes: firstLines(j.body),
      zip: asset(/-windows\.zip$/i) || asset(/\.zip$/i), apk: asset(/-android\.apk$/i), checked: Date.now() };
    cache = { t: Date.now(), data }; return data;
  } catch (e) {
    const why = e.name === 'TimeoutError' || /fetch failed|ENOTFOUND|EAI_AGAIN|ECONN/i.test(String(e.message) + String(e.cause && e.cause.code)) ? 'no internet connection (or GitHub did not answer)' : e.message;
    const data = { ...(cache ? cache.data : {}), error: why, page: (cache && cache.data.page) || PAGE, checked: Date.now() };
    cache = { t: Date.now() - 55 * 60 * 1000, data }; return data;   // remember the failure for 5 minutes, then try again
  }
}
async function status(force) {
  const l = await latest(force); const u = updater();
  return { current: CURRENT === 'dev' ? PKG_VERSION + ' (from source)' : CURRENT, latest: l.version || null, page: l.page, published: l.published || null, notes: l.notes || '',
    zip: l.zip || null, apk: l.apk || null, checked: l.checked, error: l.error || '', update: !!(l.version && l.zip && newer(l.version, CURRENT)),   // only once its Windows file is there (kit 1.1)
    canUpdate: u.cantUpdate(), progress: st.state === 'downloading' ? require('./pipeline').state.progress : null, state: st.state, readyVersion: st.version, updateError: st.error, notice: st.notice };
}

// Update: download and check it (a job, so the status bar shows it and Stop works)
function download() {
  const P = require('./pipeline');
  if (st.state === 'downloading') return { already: true };
  const why = updater().cantUpdate(); if (why) throw new Error(why);
  st.error = '';
  return P.job('update', async (ctl) => {
    const u = updater(); st.state = 'downloading';
    const r = await u.check();   // ask again right before downloading
    if (!r.newer) { st.state = 'idle'; throw new Error(`There's nothing newer than ${CURRENT}.`); }
    const label = `Collection Sorter ${r.version}`; st.version = r.version;
    P.emit({ phase: 'download', file: label, got: 0, total: r.size });
    const stopper = setInterval(() => { if (ctl.cancelled) u.cancel(); }, 200);
    try {
      await u.download(r, (got, total) => P.emit({ phase: 'download', file: label, got, total }));
      P.emit({ phase: 'download', file: label, note: 'Checked. Ready to install.', finished: true });
      st.state = 'ready'; return { ready: r.version };
    } catch (e) {
      st.state = 'idle'; st.version = null;
      if (ctl.cancelled) return { cancelled: true };
      st.error = e.message; throw e;
    } finally { clearInterval(stopper); }
  }, 'Download the update');
}

// Restart now / When I quit: running jobs are stopped the normal way first, then the window process installs and quits
async function install(when) {
  const P = require('./pipeline');
  if (st.state !== 'ready' || !st.version) throw new Error('Nothing has been downloaded yet.');
  if (when === 'now') {
    if (P.busy()) { P.cancelAll(); for (let i = 0; i < 600 && P.busy(); i++) await new Promise((r) => setTimeout(r, 100)); }
    if (P.busy()) throw new Error(`${P.state.job} didn't stop, so the update wasn't installed yet. Try again when it has finished.`);
    st.state = 'installing';
  }
  if (!process.send) { st.state = 'ready'; throw new Error('Only the app itself can install updates.'); }
  // the window process starts the swap script and answers; it quits only if the script started
  const answer = await new Promise((resolve) => {
    const t = setTimeout(() => { process.off('message', on); resolve({ ok: false, message: 'The app did not answer, so the update was not started.' }); }, 40000);
    function on(m) { if (m && m.type === 'update-install-result') { clearTimeout(t); process.off('message', on); resolve(m); } }
    process.on('message', on);
    process.send({ type: 'update-install', when: when === 'now' ? 'now' : 'quit', version: st.version });
  });
  if (!answer.ok) { st.state = 'ready'; st.error = answer.message || 'The update could not be started.'; throw new Error(`${st.error} The app stays open, and the update is still ready to try again.`); }
  st.error = ''; return { ok: true, when };
}

// At start: "Updated to X" (this version is newer than the last one that ran), or the script's message if it failed;
// about a minute later, tidy up the old program folder and the update's working folder (keeping update.log).
function onStart(db) {
  try {
    const last = db.kvGet('lastVersion', null);
    if (CURRENT !== 'dev' && last && newer(CURRENT, last)) st.notice = { ok: true, text: `Updated to ${CURRENT}.` };
    if (CURRENT !== 'dev') db.kvSet('lastVersion', CURRENT);
    const res = path.join(updater().work, 'result.json');
    if (fs.existsSync(res)) {
      const j = JSON.parse(fs.readFileSync(res, 'utf8').replace(/^\uFEFF/, ''));
      if (j.ok !== true) st.notice = { ok: false, text: `The last update didn't go in: ${String(j.message || 'no reason given')}` };
    }
    if (st.notice) log(st.notice.text);
  } catch (e) { log('Could not read the last update\'s result: ' + e.message); }
  if (CURRENT === 'dev') return;
  setTimeout(() => { try { const r = updater().finishOnStart(); if (r) log(`Tidied up after the update (${r.ok ? 'it worked' : r.message}).`); } catch { /* never mind */ } }, 60 * 1000).unref();
}
function noticeSeen() { st.notice = null; }

module.exports = { status, newer, PAGE, download, install, onStart, noticeSeen, CURRENT };
