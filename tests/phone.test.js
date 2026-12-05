'use strict';
// The phone listener's guard: only home-network addresses are answered.
const test = require('node:test');
const assert = require('node:assert');
const os = require('os'); const path = require('path'); const fs = require('fs');
process.env.CS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'csphone-'));
const phone = require('../engine/phone');

test('home-network addresses are allowed', () => {
  for (const a of ['192.168.0.10', '::ffff:192.168.1.20', '10.0.0.5', '172.16.4.1', '172.31.255.1', '169.254.3.3', '100.64.1.1', '127.0.0.1', '::1', 'fe80::1', 'fd12::5']) assert.ok(phone.isPrivate(a), a);
});
test('internet addresses are refused', () => {
  for (const a of ['8.8.8.8', '::ffff:1.1.1.1', '172.32.0.1', '172.15.0.1', '100.128.0.1', '2001:4860::8888', '', null]) assert.ok(!phone.isPrivate(a), String(a));
});
test('pairing: a code works once, wrong codes run out', async () => {
  const S = require('../engine/settings'); S.save({ phone: { enabled: true, port: 47999 } });
  const c = await phone.codeInfo();
  assert.match(c.code, /^\d{6}$/); assert.match(c.link, /^csorter:\/\/pair\?/); assert.ok(c.qr.includes('<svg'));
  assert.equal(phone.tryPair('000000' === c.code ? '111111' : '000000', 'x').status, 403);
  const ok = phone.tryPair(c.code.slice(0, 3) + ' ' + c.code.slice(3), 'My phone'); assert.match(ok.key, /^[a-f0-9]{64}$/);
  assert.equal(phone.tryPair(c.code, 'again').status, 410);
  const c2 = await phone.codeInfo(); for (let i = 0; i < 4; i++) phone.tryPair('999999' === c2.code ? '888888' : '999999', 'x');
  assert.equal(phone.tryPair('999999' === c2.code ? '888888' : '999999', 'x').status, 429);
  assert.equal(phone.tryPair(c2.code, 'x').status, 410);   // gone after 5 wrong tries
  // the key is checked by hash; removing the phone stops it
  const req = { headers: { 'x-device': ok.key }, socket: { remoteAddress: '192.168.0.9' } }; const u = new URL('http://x/api/state');
  const d = phone.deviceFor(req, u); assert.equal(d.name, 'My phone');
  assert.ok(!JSON.stringify(phone.list()).includes(ok.key), 'the key itself is never stored');
  phone.remove(d.id); assert.equal(phone.deviceFor(req, u), null);
});
