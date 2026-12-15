'use strict';
// Is there a newer version? Asks GitHub for the latest release of the app (at most once an hour; "Check now"
// asks again). Nothing is downloaded or installed: the app shows the download page and you install it yourself.
const REPO = 'Sezekai/collection-sorter';
const PAGE = `https://github.com/${REPO}/releases/latest`;
let cache = null;   // { t, data }

const parts = (v) => String(v || '').replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((x) => parseInt(x, 10) || 0);
function newer(a, b) { const x = parts(a), y = parts(b); for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i]; } return false; }   // is a newer than b?

async function latest(force) {
  if (!force && cache && Date.now() - cache.t < 60 * 60 * 1000) return cache.data;
  try {
    const r = await fetch(process.env.CS_UPDATE_API || `https://api.github.com/repos/${REPO}/releases/latest`, { headers: { 'user-agent': 'collection-sorter', accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const j = await r.json(); const asset = (re) => { const a = (j.assets || []).find((x) => re.test(x.name)); return a ? { name: a.name, url: a.browser_download_url, size: a.size } : null; };
    const data = { version: String(j.tag_name || '').replace(/^v/i, ''), error: '', page: j.html_url || PAGE, published: j.published_at || null, zip: asset(/\.zip$/i), apk: asset(/\.apk$/i), checked: Date.now() };
    cache = { t: Date.now(), data }; return data;
  } catch (e) {
    const why = e.name === 'TimeoutError' || /fetch failed|ENOTFOUND|EAI_AGAIN|ECONN/i.test(String(e.message) + String(e.cause && e.cause.code)) ? 'no internet connection (or GitHub did not answer)' : e.message;
    const data = { ...(cache ? cache.data : {}), error: why, page: (cache && cache.data.page) || PAGE, checked: Date.now() };
    cache = { t: Date.now() - 55 * 60 * 1000, data }; return data;   // remember the failure for 5 minutes, then try again
  }
}
async function status(force) {
  const current = require('../package.json').version; const l = await latest(force);
  return { current, latest: l.version || null, page: l.page, published: l.published || null, zip: l.zip || null, apk: l.apk || null, checked: l.checked, error: l.error || '', update: !!(l.version && newer(l.version, current)) };
}
module.exports = { status, newer, PAGE };
