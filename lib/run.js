// Runs a command to its end. line(text) hears every line; the signal stops it and what it started.
const { spawn, execFile } = require('child_process');

// Keys and settings of Claude and RemAI are nobody else's business.
const clean = env => Object.fromEntries(Object.entries(env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|REMAI|MCP)/i.test(k)));

function finish(c, { line = () => {}, signal } = {}) {
  return new Promise((ok, no) => {
    const lines = [];
    let rest = '';
    const hear = d => {
      const all = (rest + d).split(/\r?\n/);
      rest = all.pop();
      for (const l of all) {
        lines.push(l);
        if (lines.length > 60000) lines.shift();
        line(l);
      }
    };
    for (const s of [c.stdout, c.stderr]) {
      s.setEncoding('utf8');
      s.on('data', hear);
    }
    const stop = () => execFile('taskkill', ['/pid', String(c.pid), '/T', '/F'], { windowsHide: true }, () => {});
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
    c.on('error', no);
    c.on('close', code => {
      signal?.removeEventListener('abort', stop);
      if (rest) lines.push(rest);
      signal?.aborted ? no(new Error('stopped')) : ok({ code, lines });
    });
  });
}
function run(file, args, { cwd, ...how } = {}) {
  const script = /\.bat$/i.test(file),
    quoted = [file, ...args].map(a => `"${a}"`).join(' ');
  return finish(
    script
      ? spawn('cmd.exe', ['/d', '/s', '/c', `"${quoted}"`], { cwd, windowsHide: true, windowsVerbatimArguments: true })
      : spawn(file, args, { cwd, windowsHide: true }),
    how
  );
}
// A command line the user approved, as they would type it in the folder. CI tells test programs not to wait for changes.
// bare: also without anything that looks like a password, for commands a model thought of.
const SECRET = /TOKEN|SECRET|PASSW|API_?KEY|CREDENTIAL|PRIVATE/i;
const shell = (command, { cwd, bare, ...how }) =>
  finish(
    spawn('cmd.exe', ['/d', '/s', '/c', `"${command}"`], {
      cwd,
      windowsHide: true,
      windowsVerbatimArguments: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...Object.fromEntries(Object.entries(clean(process.env)).filter(([k]) => !bare || !SECRET.test(k))),
        CI: '1',
        NO_COLOR: '1',
        FORCE_COLOR: '0'
      }
    }),
    how
  );
module.exports = { run, shell };
