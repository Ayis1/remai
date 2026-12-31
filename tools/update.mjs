// Brings RemAI up to date in one step: npm run update
// It waits until no job or chat uses the model, fetches the newest version from
// GitHub, builds it next to the old one, closes RemAI, swaps the two and opens
// it again when it was open. When anything goes wrong, the old one stays.
// Only a version whose tests passed on GitHub is installed, because the folder is live for Claude the moment it is fetched.
//   --here      builds what is in this folder, without fetching
//   --untested  installs the newest version whatever its tests say
//   --log file  also writes what it does into this file, for the button in the app
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url),
  { Line } = require('../lib/line'),
  { tested, place } = require('../lib/update');
const root = path.join(import.meta.dirname, '..'),
  name = 'RemAI-win32-x64',
  dist = path.join(root, 'dist');
const home = path.join(fs.existsSync(path.join(dist, 'next', name)) ? path.join(dist, 'next') : dist, name); // where the shortcuts point
const fresh = path.join(dist, 'new', name),
  old = path.join(dist, 'old', name);
const data = process.env.REMAI_DATA || path.join(process.env.APPDATA, 'RemAI');
// The app starts this without a window and reads the file to say how far it is.
const file = process.argv[process.argv.indexOf('--log') + 1];
if (process.argv.includes('--log') && file)
  for (const k of ['log', 'error']) {
    const usual = console[k];
    console[k] = (...a) => {
      usual(...a);
      try {
        fs.appendFileSync(file, a.join(' ') + '\n');
      } catch {
        /* the console has it */
      }
    };
  }
const nap = ms => new Promise(r => setTimeout(r, ms));
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const run = (file, ...args) => execFileSync(process.execPath, [file, ...args], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
const { PSModulePath, ...env } = process.env;
// The windows of this copy of RemAI, not of a test copy somewhere else.
const running = () =>
  new Promise(ok =>
    execFile(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        'Get-CimInstance Win32_Process -Filter "Name=\'RemAI.exe\'" | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$($_.ExecutablePath)|$($_.CommandLine)" }'
      ],
      { env, windowsHide: true },
      (e, out) => {
        if (e) return ok(null);
        const all = out
          .trim()
          .split(/\r?\n/)
          .map(l => l.split('|'))
          .filter(p => p[2]?.toLowerCase() === path.join(home, 'RemAI.exe').toLowerCase());
        ok(
          all
            .filter(p => !all.some(q => q[0] === p[1]))
            .map(p => ({ pid: p[0], quiet: /--at=|--reader=|[\\/]bridge[\\/]\w+\.js/.test(p.slice(3).join('|')) }))
        );
      }
    )
  );
// Virus scanners hold on to new files for a moment.
const move = async (from, to) => {
  for (let i = 1; ; i++)
    try {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      return fs.renameSync(from, to);
    } catch (e) {
      if (i === 20) throw e;
      await nap(500);
    }
};

// What GitHub says about the tests of a commit. Throws with the reason when they did not pass.
async function passed(sha) {
  const anyway = 'To install it anyway: npm run update -- --untested',
    state = await tested(place(git('remote', 'get-url', 'origin')), sha);
  if (state === 'passed') return;
  if (state === 'unknown') throw new Error(`GitHub did not say whether the tests of ${sha.slice(0, 7)} passed. ${anyway}`);
  if (state === 'running')
    throw new Error(`The tests of ${sha.slice(0, 7)} are still running on GitHub. Try again in a few minutes. ${anyway}`);
  throw new Error(
    `${state === 'none' ? 'No tests' : 'The tests'} of ${sha.slice(0, 7)} ${state === 'none' ? 'ran' : 'did not pass'} on GitHub. ${anyway}`
  );
}

async function update() {
  if (!process.argv.includes('--here')) {
    if (git('status', '--porcelain', '--untracked-files=no'))
      throw new Error('There are changes here that are not committed. Commit them first, or build them with: npm run update -- --here');
    const lock = () => fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'),
      before = lock();
    console.log('Fetching the newest version.');
    git('fetch', '-q', 'origin', 'main');
    const sha = git('rev-parse', 'FETCH_HEAD');
    if (!process.argv.includes('--untested') && sha !== git('rev-parse', 'HEAD')) await passed(sha);
    git('merge', '-q', '--ff-only', sha);
    if (lock() !== before) {
      console.log('Installing what it needs.');
      execFileSync('npm ci', { cwd: root, shell: true, stdio: ['ignore', 'ignore', 'inherit'] });
    }
  }
  console.log('Building.');
  fs.rmSync(path.dirname(fresh), { recursive: true, force: true });
  run('tools/build.mjs', path.join('dist', 'new'));
  if (!fs.existsSync(path.join(fresh, 'RemAI.exe'))) throw new Error('The build made no RemAI.exe.');

  // Without a window: jobs the app gave, and what keeps the PC awake for them. They wait for this, are closed, and go on where they were.
  const all = await running(),
    quiet = (all || []).filter(p => p.quiet),
    open = (all || []).filter(p => !p.quiet);
  if (!all) throw new Error('Windows did not say whether RemAI is open.');
  if (all.length) {
    console.log('Closing RemAI.');
    for (const { pid } of quiet)
      try {
        execFileSync('taskkill', ['/f', '/pid', pid], { stdio: 'ignore' });
      } catch {
        /* checked below */
      }
    for (const { pid } of open)
      try {
        execFileSync('taskkill', ['/pid', pid], { stdio: 'ignore' });
      } catch {
        /* checked below */
      }
    for (let i = 0; ; i++) {
      const left = await running();
      if (left && !left.length) break;
      if (i === 15) throw new Error('RemAI did not close. Close it and run this again.');
      await nap(500);
    }
  }
  const start = () => {
    if (quiet.length) spawn(path.join(home, 'RemAI.exe'), ['--at=jobs'], { detached: true, stdio: 'ignore' }).unref();
    if (open.length) spawn(path.join(home, 'RemAI.exe'), [], { detached: true, stdio: 'ignore' }).unref();
  };
  try {
    fs.rmSync(path.dirname(old), { recursive: true, force: true });
    if (fs.existsSync(home)) await move(home, old);
    try {
      await move(fresh, home);
    } catch (e) {
      if (fs.existsSync(old)) await move(old, home);
      throw e;
    }
  } finally {
    start();
  }
  console.log(
    `RemAI is up to date (${git('log', '-1', '--format=%h %s')}).${open.length ? ' It is open again.' : ''} The version before is in dist/old.`
  );
}

console.log('Waiting until no job or chat uses the model.');
const end = await new Line(data).take({ at: 0 }); // before waiting jobs, which stay in line meanwhile
try {
  await update();
} catch (e) {
  console.error(`Nothing was swapped. ${e.message}`);
  process.exitCode = 1;
} finally {
  await end();
}
