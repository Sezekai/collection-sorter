'use strict';
// The phone app (STANDARDS.md "Phone"): paired phones on the home network use the app through a second listener.
//  - Off until you turn it on in Settings → Phone (that is when Windows asks about the firewall).
//  - Only private (home network) addresses are answered; everything under /api/ needs a paired phone's key.
//  - Pairing: a 6-digit code (also in a QR code) shown on the PC, valid 10 minutes, single use, 5 wrong tries and it is gone.
//  - Each phone gets its own key (only a hash is kept, in phones.json); Settings → Phone lists and removes them.
//  - Discovery: the phone app sends "CSDISCOVER1" by UDP broadcast; the PC answers with its name and port.
const http = require('http');
const dgram = require('dgram');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const settingsMod = require('./settings');
const { log } = require('./util');

const FILE = path.join(settingsMod.DATA_DIR, 'phones.json');
const DISCOVERY_PORT = 47816;
const COOKIE = 'csd';
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

let phones = null;
function list() { if (!phones) { try { phones = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { phones = { pcId: crypto.randomBytes(8).toString('hex'), devices: [] }; save(); } } return phones; }
function save() { try { const tmp = FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(phones, null, 2)); fs.renameSync(tmp, FILE); } catch (e) { log.warn('could not save the paired phones:', e.message); } }
function devicesPublic() { return list().devices.map((d) => ({ id: d.id, name: d.name, created: d.created, lastSeen: d.lastSeen || null, ip: d.ip || '' })); }
function remove(id) { const L = list(); const n = L.devices.length; L.devices = L.devices.filter((d) => d.id !== id); save(); return n !== L.devices.length; }

// ---- who is asking ----
// home-network addresses only: 10/8, 172.16/12, 192.168/16, 169.254/16 (link-local), 100.64/10 (some routers' mesh / CGNAT), IPv6 link-local and ULA, and this PC itself
function isPrivate(addr) {
  let a = String(addr || '').toLowerCase(); if (a.startsWith('::ffff:')) a = a.slice(7);
  if (a === '127.0.0.1' || a === '::1') return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(a);
  if (m) { const [x, y] = [+m[1], +m[2]]; return x === 10 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254) || (x === 100 && y >= 64 && y <= 127); }
  return /^fe[89ab][0-9a-f]:/.test(a) || /^f[cd][0-9a-f]{2}:/.test(a);
}
const cookieOf = (req) => { const m = new RegExp('(?:^|;\\s*)' + COOKIE + '=([a-f0-9]{64})').exec(req.headers.cookie || ''); return m ? m[1] : null; };
// the phone's key: cookie (the page, pictures, videos), header (the app), or ?d= (a link)
function keyOf(req, u) { return cookieOf(req) || (/^[a-f0-9]{64}$/.test(req.headers['x-device'] || '') ? req.headers['x-device'] : null) || (/^[a-f0-9]{64}$/.test(u.searchParams.get('d') || '') ? u.searchParams.get('d') : null); }
function deviceFor(req, u) {
  const k = keyOf(req, u); if (!k) return null; const h = hash(k);
  const d = list().devices.find((x) => x.hash === h); if (!d) return null;
  const now = Date.now(); if (!d.lastSeen || now - d.lastSeen > 60000 || d.ip !== req.socket.remoteAddress) { d.lastSeen = now; d.ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''); save(); }
  return d;
}

// ---- pairing ----
let pairing = null;   // { code, expires, tries }
function newCode() {
  pairing = { code: String(crypto.randomInt(0, 1e6)).padStart(6, '0'), expires: Date.now() + 10 * 60 * 1000, tries: 0 };
  return pairing;
}
function addresses() {
  const out = [];
  for (const [name, list2] of Object.entries(os.networkInterfaces())) for (const i of list2 || []) {
    if (i.family !== 'IPv4' || i.internal || !isPrivate(i.address)) continue;
    if (/vEthernet|VirtualBox|VMware|WSL|Hyper-V|docker|vbox|Loopback|Bluetooth/i.test(name)) continue;   // virtual adapters the phone can't reach
    out.push({ ip: i.address, name });
  }
  // Wi-Fi / Ethernet first
  return out.sort((a, b) => (/wi-?fi|wlan|wireless/i.test(b.name) - /wi-?fi|wlan|wireless/i.test(a.name)) || (/^192\.168\./.test(b.ip) - /^192\.168\./.test(a.ip)));
}
const pcName = () => os.hostname();
async function codeInfo() {
  const S = settingsMod.load(); const p = newCode(); const ips = addresses().map((a) => a.ip);
  const link = `csorter://pair?h=${encodeURIComponent(ips.join(','))}&p=${S.phone.port}&c=${p.code}&n=${encodeURIComponent(pcName())}&id=${list().pcId}`;
  let qr = ''; try { qr = await require('qrcode').toString(link, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }); } catch (e) { log.warn('QR code failed:', e.message); }
  return { code: p.code, expires: p.expires, link, qr, addresses: ips, port: S.phone.port, name: pcName() };
}
function tryPair(code, name, ip) {
  if (!pairing || Date.now() > pairing.expires) return { error: 'No pairing code is showing on the PC (or it ran out). On the PC: Settings → Phone → Pair a phone.', status: 410 };
  if (String(code || '').replace(/\D/g, '') !== pairing.code) {
    pairing.tries++; if (pairing.tries >= 5) { pairing = null; return { error: 'Too many wrong codes. Make a new one on the PC: Settings → Phone → Pair a phone.', status: 429 }; }
    return { error: `That code is not right (${5 - pairing.tries} tries left).`, status: 403 };
  }
  pairing = null;
  const key = crypto.randomBytes(32).toString('hex');
  const d = { id: crypto.randomBytes(6).toString('hex'), name: String(name || 'Phone').slice(0, 60), hash: hash(key), created: Date.now(), lastSeen: Date.now(), ip: String(ip || '').replace(/^::ffff:/, '') };
  list().devices.push(d); save(); log(`Phone paired: ${d.name} (${d.ip})`);
  require('./pipeline').bus.emit('phones', devicesPublic());
  return { key, device: { id: d.id, name: d.name } };
}

// ---- the listener for the home network (the PC window keeps its own, on 127.0.0.1 only) ----
let server = null, udp = null, state = { listening: false, port: 0, error: '' };
function status() { const S = settingsMod.load(); return { enabled: !!S.phone.enabled, ...state, addresses: addresses(), name: pcName(), devices: devicesPublic(), pairing: pairing && Date.now() < pairing.expires ? { expires: pairing.expires } : null }; }

function apply(handler) {
  const S = settingsMod.load(); const want = !!S.phone.enabled; const port = +S.phone.port || 47815;
  if (!want || (server && state.port !== port)) stop();
  if (!want || server) return status();
  state = { listening: false, port, error: '' };
  server = http.createServer((req, res) => handler(req, res));
  server.on('error', (e) => { state.error = e.code === 'EADDRINUSE' ? `Port ${port} is already in use by another program. Pick another port below.` : e.message; state.listening = false; log.warn('phone listener:', state.error); try { server.close(); } catch { /* gone */ } server = null; });
  server.listen(port, '0.0.0.0', () => { state.listening = true; log(`Phone access on: ${addresses().map((a) => a.ip + ':' + port).join(', ') || 'port ' + port}`); });
  // discovery
  try {
    udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    udp.on('message', (msg, rinfo) => {
      if (!isPrivate(rinfo.address) || !String(msg).startsWith('CSDISCOVER1')) return;
      const reply = Buffer.from(JSON.stringify({ app: 'collection-sorter', name: pcName(), port, id: list().pcId, version: require('../package.json').version }));
      udp.send(reply, rinfo.port, rinfo.address);
    });
    udp.on('error', (e) => { log.warn('phone discovery:', e.message); try { udp.close(); } catch { /* gone */ } udp = null; });
    udp.bind(DISCOVERY_PORT, '0.0.0.0');
  } catch (e) { log.warn('phone discovery:', e.message); }
  return status();
}
function stop() {
  if (server) { try { server.close(); server.closeAllConnections && server.closeAllConnections(); } catch { /* gone */ } server = null; }
  if (udp) { try { udp.close(); } catch { /* gone */ } udp = null; }
  state = { listening: false, port: 0, error: '' };
}

// ---- the Recycle Bin is reached through the desktop shell (Electron's shell.trashItem); never a permanent delete ----
function trash(files) {
  if (!process.send) return Promise.resolve(files.map((f) => ({ file: f, ok: false, error: 'the Recycle Bin can only be reached while the app is running on the PC' })));
  const id = crypto.randomUUID();
  return new Promise((resolve) => {
    const t = setTimeout(() => { process.off('message', h); resolve(files.map((f) => ({ file: f, ok: false, error: 'the PC did not answer' }))); }, 120000);
    const h = (m) => { if (m && m.type === 'trashed' && m.id === id) { clearTimeout(t); process.off('message', h); resolve(m.results || []); } };
    process.on('message', h); process.send({ type: 'trash', id, files });
  });
}

// ---- the PC's folders, for choosing folders from the phone (no Windows dialog there) ----
function listDir(dir) {
  if (!dir) {
    if (process.platform === 'win32') { const out = []; for (const L of 'CDEFGHIJKLMNOPQRSTUVWXYZ') { const p = L + ':\\'; try { fs.accessSync(p); out.push({ name: L + ':', path: p }); } catch { /* no drive */ } } return { path: '', parent: null, dirs: out }; }
    dir = '/';
  }
  const abs = path.resolve(dir); let ents = [];
  try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { const err = new Error(`Can't open ${abs}: ${e.code === 'ENOENT' ? 'it does not exist' : e.message}`); err.status = 400; throw err; }
  const dirs = ents.filter((e) => e.isDirectory() && !/^(\$|System Volume Information$)/.test(e.name)).map((e) => ({ name: e.name, path: path.join(abs, e.name) })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  const up = path.dirname(abs); return { path: abs, parent: up === abs ? (process.platform === 'win32' ? '' : null) : up, dirs };
}

module.exports = { COOKIE, isPrivate, deviceFor, codeInfo, tryPair, apply, stop, status, devicesPublic, remove, trash, listDir, pcName, addresses, list };
