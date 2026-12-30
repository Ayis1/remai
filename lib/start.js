// Starts a program that goes on without RemAI, and that nobody sees. A program that is only detached has no console,
// so Windows opens a window for everything it starts itself. This one gets a hidden console, which those share.
const os = require('os');
const { spawn, execFile } = require('child_process');

const quoted = s => `'${String(s).replaceAll("'", "''")}'`;
// It works in the folder for temporary files: a program that stays in RemAI's own folder holds it, and then RemAI cannot be updated.
// Returns its number, or 0 when it did not start.
function hidden(file, args, env = process.env) {
  if (process.platform !== 'win32') {
    const c = spawn(file, args, { detached: true, stdio: 'ignore', env, cwd: os.tmpdir() });
    c.on('error', () => {});
    c.unref();
    return Promise.resolve(c.pid || 0);
  }
  return new Promise(ok =>
    execFile(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `(Start-Process -FilePath ${quoted(file)} -ArgumentList ${args.map(quoted).join(',')} -WorkingDirectory ${quoted(os.tmpdir())} -WindowStyle Hidden -PassThru).Id`
      ],
      { windowsHide: true, timeout: 20000, env },
      (_e, out) => ok(parseInt(out, 10) || 0)
    )
  );
}
module.exports = { hidden };
