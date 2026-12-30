// RemAI started by Windows at a set time, without a window. It gives the job
// to a program of its own and keeps the PC awake until the work is done.
//   --at=<id>   what stands under that id in times.json
//   --at=jobs   only takes up jobs that were cut off, after an update
const { app, powerSaveBlocker } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const id = process.argv.find(a => a.startsWith('--at=')).slice(5),
  root = process.env.REMAI_DATA || app.getPath('userData');
app.disableHardwareAcceleration();
const own = path.join(os.tmpdir(), 'remai-at-' + process.pid);
app.setPath('userData', own);
const open = () => {
  try {
    return fs
      .readdirSync(path.join(root, 'jobs'))
      .filter(f => /^[0-9a-f-]{36}\.json$/.test(f))
      .some(f => {
        const at = path.join(root, 'jobs', f);
        if (Date.now() - fs.statSync(at).mtimeMs > 12 * 3600e3) return false;
        try {
          const r = JSON.parse(fs.readFileSync(at, 'utf8'));
          return r.keep && !r.over;
        } catch {
          return true;
        }
      });
  } catch {
    return false;
  }
};
app.whenReady().then(() => {
  powerSaveBlocker.start('prevent-app-suspension');
  execFile(
    process.execPath,
    [path.join(__dirname, 'bridge', 'ask.js'), JSON.stringify(id === 'jobs' ? { revive: true } : { at: id })],
    { windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', REMAI_DATA: root } },
    () => {
      const from = Date.now(),
        look = () => {
          if (!open() || Date.now() - from > 14 * 3600e3) {
            app.exit();
            return;
          }
          setTimeout(look, 3000);
        };
      look();
    }
  );
});
// Nobody is there to close a message about an error, and Windows may still hold files of this folder.
process.on('uncaughtException', e => {
  console.error(e);
  app.exit(1);
});
app.on('quit', () => {
  try {
    fs.rmSync(own, { recursive: true, force: true });
  } catch {
    /* the next one clears it */
  }
});
try {
  for (const f of fs.readdirSync(os.tmpdir()))
    if (/^remai-at-\d+$/.test(f) && path.join(os.tmpdir(), f) !== own)
      try {
        process.kill(+f.slice(9), 0);
      } catch (e) {
        if (e.code === 'ESRCH') fs.rmSync(path.join(os.tmpdir(), f), { recursive: true, force: true });
      }
} catch {
  /* later */
}
