'use strict';
// Stands in for the desktop window in tests: starts the engine with the same message channel and answers its
// "trash" requests by moving the file into $CS_FAKE_BIN (the real window uses Windows' Recycle Bin).
// CS_FAKE_BIN=refuse makes every file fail, like a drive without a Recycle Bin.
const { fork } = require('child_process'); const fs = require('fs'); const path = require('path');
const bin = process.env.CS_FAKE_BIN || '';
const eng = fork(path.join(__dirname, '..', 'engine', 'server.js'), [], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
eng.stdout.pipe(process.stdout); eng.stderr.pipe(process.stderr);
eng.on('message', (m) => {
  // an update to install: the real window starts apply-update.ps1 and quits; here it is only written down
  if (m && m.type === 'update-install') {
    if (process.env.CS_FAKE_INSTALL) fs.writeFileSync(process.env.CS_FAKE_INSTALL, JSON.stringify(m));
    const fail = process.env.CS_FAKE_INSTALL_FAIL && fs.existsSync(process.env.CS_FAKE_INSTALL_FAIL);   // a failed start, like a missing script
    eng.send(fail ? { type: 'update-install-result', ok: false, message: "The update couldn't be started: apply-update.ps1 was not found." } : { type: 'update-install-result', ok: true });
    return;
  }
  if (!m || m.type !== 'trash') return;
  const results = m.files.map((f) => {
    if (bin === 'refuse') return { file: f, ok: false, error: 'this drive has no Recycle Bin' };
    try { fs.mkdirSync(bin, { recursive: true }); fs.renameSync(f, path.join(bin, path.basename(f))); return { file: f, ok: true }; } catch (e) { return { file: f, ok: false, error: e.message }; }
  });
  eng.send({ type: 'trashed', id: m.id, results });
});
eng.on('exit', (c) => process.exit(c || 0));
process.on('SIGTERM', () => eng.kill());
process.on('SIGUSR2', () => eng.send({ type: 'shutdown' }));   // what quitting the app does
