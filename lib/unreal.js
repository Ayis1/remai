// What it takes to work on an Unreal project: open it in the editor, build it,
// run its tests and play it. A project's own scripts in Tools go first, because
// they know its settings. Only fixed commands run here, never text from a model.
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn, execFile } = require('child_process');

const PORT = +process.env.REMAI_UNREAL_PORT || 8791; // for the connector Epic ships with the editor

function find(folder) {
  let names = []; try { names = fs.readdirSync(folder); } catch { return null; }
  const file = names.find(n => /\.uproject$/i.test(n));
  if (!file) return null;
  let about = {}; try { about = JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8').replace(/^\uFEFF/, '')); } catch { /* the name is enough */ }
  return { name: path.basename(file, path.extname(file)), folder, file: path.join(folder, file), version: about.EngineAssociation || '' };
}
// PSModulePath can come from a newer PowerShell, and then the old one searches a long time in the wrong places.
const { PSModulePath, ...ENV } = process.env;
const ask = (exe, args) => new Promise(ok => execFile(exe, args, { windowsHide: true, maxBuffer: 4e6, env: ENV, timeout: 20000 }, (e, out) => ok(e ? '' : String(out))));
async function engine(p) {
  if (process.env.UE_ROOT) return process.env.UE_ROOT;
  const v = /^[\d.]+$/.test(p.version) ? p.version : '';
  const told = v && /InstalledDirectory\s+REG_SZ\s+(.+)/.exec(await ask('reg', ['query', `HKLM\\SOFTWARE\\EpicGames\\Unreal Engine\\${v}`, '/v', 'InstalledDirectory']))?.[1].trim();
  const at = [told, path.join(os.homedir(), 'Epic Games', `UE_${v}`), path.join(process.env.ProgramFiles || 'C:/Program Files', 'Epic Games', `UE_${v}`)].find(d => d && fs.existsSync(path.join(d, 'Engine')));
  if (!at) throw new Error(`Unreal Engine ${p.version} was not found on this PC.`);
  return at;
}
const exe = (root, name) => path.join(root, 'Engine', 'Binaries', 'Win64', name);

// The editors and games that have this project open: [{ pid, game }]
async function open(p) {
  const out = await ask('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name like 'UnrealEditor%'\" | ForEach-Object { \"$($_.ProcessId)|$($_.CommandLine)\" }"]);
  const name = path.basename(p.file).toLowerCase();
  return out.split(/\r?\n/).filter(l => l.toLowerCase().includes(name)).map(l => ({ pid: +l.split('|')[0], game: /\s-game\b|\s-run=|-unattended/i.test(l) }));
}
const answers = port => new Promise(ok => { const s = net.connect(port, '127.0.0.1', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); s.setTimeout(1500, () => { s.destroy(); ok(false); }); });

// Starts something the user keeps, such as the editor or the game window.
function start(file, args) { const c = spawn(file, args, { detached: true, stdio: 'ignore' }); c.on('error', () => {}); c.unref(); }

// Runs a command to its end. line(text) hears every line; the signal stops it and what it started.
function run(file, args, { line = () => {}, signal, cwd } = {}) {
  return new Promise((ok, no) => {
    const script = /\.bat$/i.test(file), quoted = [file, ...args].map(a => `"${a}"`).join(' ');
    const c = script ? spawn('cmd.exe', ['/d', '/s', '/c', `"${quoted}"`], { cwd, windowsHide: true, windowsVerbatimArguments: true }) : spawn(file, args, { cwd, windowsHide: true });
    const lines = []; let rest = '';
    const hear = d => { const all = (rest + d).split(/\r?\n/); rest = all.pop(); for (const l of all) { lines.push(l); if (lines.length > 60000) lines.shift(); line(l); } };
    c.stdout.on('data', hear); c.stderr.on('data', hear);
    const stop = () => execFile('taskkill', ['/pid', String(c.pid), '/T', '/F'], () => {});
    signal?.addEventListener('abort', stop, { once: true });
    c.on('error', no);
    c.on('close', code => { signal?.removeEventListener('abort', stop); if (rest) lines.push(rest); signal?.aborted ? no(new Error('stopped')) : ok({ code, lines }); });
  });
}
const own = (p, name) => { const f = path.join(p.folder, 'Tools', name + '.bat'); return fs.existsSync(f) ? f : null; };
const few = (lines, n) => [...new Set(lines.map(l => l.trim()).filter(Boolean))].slice(0, n).map(l => l.slice(0, 400));

async function build(p, how) {
  const mine = own(p, 'build'), root = mine ? '' : await engine(p);
  const r = mine ? await run(mine, [], { ...how, cwd: p.folder }) : await run(path.join(root, 'Engine/Build/BatchFiles/Build.bat'), [`${p.name}Editor`, 'Win64', 'Development', `-Project=${p.file}`, '-WaitMutex'], how);
  const wrong = few(r.lines.filter(l => /\b(error|fatal error)\b\s*([A-Z]+\d+)?\s*:|^\s*error\b|unresolved external|Unable to build|live coding is active/i.test(l)), 30);
  return { ok: r.code === 0, text: r.code === 0 ? 'The build succeeded.' : `The build failed (${r.code}).\n${(wrong.length ? wrong : few(r.lines.slice(-25), 25)).join('\n')}` };
}
async function test(p, filter, how) {
  filter = String(filter || ''); if (!/^[\w.+]*$/.test(filter)) throw new Error('A test filter has only letters, numbers, dots and +.');
  const mine = own(p, 'test'); if (!mine && !filter) filter = p.name;
  const r = mine ? await run(mine, filter ? [filter] : [], { ...how, cwd: p.folder })
    : await run(exe(await engine(p), 'UnrealEditor-Cmd.exe'), [p.file, `-ExecCmds=Automation RunTests ${filter}; Quit`, '-unattended', '-nullrhi', '-nosplash', '-nosound', '-nopause', '-stdout', '-FullStdOutLogOutput'], how);
  const done = r.lines.map(l => /Test Completed\. Result=\{(\w+)\} Name=\{([^}]*)\}/.exec(l)).filter(Boolean), bad = done.filter(m => m[1] !== 'Success');
  const why = few(r.lines.filter(l => /LogAutomationController: Error|LogMMO: Error|: Error: /i.test(l)), 25);
  const ok = done.length > 0 && !bad.length;
  return { ok, text: !done.length ? `No test ran.\n${few(r.lines.slice(-20), 20).join('\n')}` : `${done.length - bad.length} of ${done.length} tests passed.${bad.length ? `\nFailed: ${bad.map(m => m[2]).join(', ')}\n${why.join('\n')}` : ''}` };
}
const scripts = p => { try { return fs.readdirSync(path.join(p.folder, 'Tools', 'playtests')).filter(f => f.endsWith('.txt')).map(f => f.slice(0, -4)); } catch { return []; } };
async function playtest(p, name, how) {
  const mine = own(p, 'playtest');
  if (!mine || !scripts(p).includes(name)) throw new Error(mine ? `There is no playtest called ${name}. There are: ${scripts(p).join(', ')}` : 'This project has no playtests.');
  const from = Date.now(), r = await run(mine, [name], { ...how, cwd: p.folder }), dir = path.join(p.folder, 'Saved', 'Playtest');
  let shots = []; try { shots = fs.readdirSync(dir, { recursive: true }).map(f => path.join(dir, f)).filter(f => /\.png$/i.test(f) && fs.statSync(f).mtimeMs >= from); } catch { /* none */ }
  return { ok: r.code === 0, text: [`The playtest ended with ${r.code}.`, ...few(r.lines.filter(l => /LogMMO|Error:/.test(l)).slice(-40), 40), shots.length ? `Pictures:\n${shots.join('\n')}` : 'It saved no pictures.'].join('\n') };
}
async function play(p) {
  const mine = own(p, 'play');
  if (mine) await run(mine, [], { cwd: p.folder }); else start(exe(await engine(p), 'UnrealEditor.exe'), [p.file, '-game', '-windowed', '-ResX=1600', '-ResY=900']);
}
async function openEditor(p) { start(exe(await engine(p), 'UnrealEditor.exe'), [p.file, '-ModelContextProtocolStartServer', `-ModelContextProtocolPort=${PORT}`]); }
function log(p, words, n = 60) {
  const text = fs.readFileSync(path.join(p.folder, 'Saved', 'Logs', p.name + '.log'), 'utf8').split(/\r?\n/), low = String(words || '').toLowerCase();
  return text.filter(l => l.toLowerCase().includes(low)).slice(-Math.min(n, 200)).join('\n') || 'Nothing in the log fits.';
}
module.exports = { PORT, find, open, answers, build, test, playtest, scripts, play, openEditor, log };
