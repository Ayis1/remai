// Starts a program that goes on without RemAI, and that nobody sees. A program that is only detached has no console,
// so Windows opens a window for everything it starts itself. This one gets a hidden console, which those share.
const { spawn, execFile } = require('child_process');

const quoted = s => `'${String(s).replaceAll("'", "''")}'`;
// Returns its number, or 0 when it did not start.
function hidden(file, args, env = process.env) {
  if (process.platform !== 'win32') {
    const c = spawn(file, args, { detached: true, stdio: 'ignore', env });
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
        `(Start-Process -FilePath ${quoted(file)} -ArgumentList ${args.map(quoted).join(',')} -WindowStyle Hidden -PassThru).Id`
      ],
      { windowsHide: true, timeout: 20000, env },
      (_e, out) => ok(parseInt(out, 10) || 0)
    )
  );
}
module.exports = { hidden };
