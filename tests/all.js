// Runs the tests, each as a program of its own, and shows only what went wrong.
// Usage: node tests/all.js [names] [--one-by-one] [--quick]
//   --quick  only the tests that open no window, about a minute
const fs = require('fs');
const { spawn, execFileSync } = require('child_process');
const path = require('path');

const ALL = [
  'look',
  'advise',
  'edits',
  'fit',
  'begin',
  'claude',
  'partly',
  'tidy',
  'commands',
  'rules',
  'search',
  'judge',
  'steps',
  'engine',
  'jobs',
  'work',
  'plan',
  'handover',
  'link',
  'queue',
  'times',
  'controls',
  'chat',
  'models',
  'library',
  'tools',
  'web',
  'unreal',
  'both',
  'bridge',
  'aware',
  'ui'
];
const args = process.argv.slice(2),
  named = args.filter(a => !a.startsWith('--')),
  slow = args.includes('--one-by-one'),
  quick = args.includes('--quick');
// A test that opens the window waits for the screen, and on a busy machine that wait can run out without anything being wrong.
const windowed = name => /require\('\.\/harness'\)|_electron/.test(fs.readFileSync(path.join(__dirname, name + '.js'), 'utf8'));
const unknown = named.filter(n => !ALL.includes(n));
if (unknown.length) {
  console.error(`There is no test called ${unknown.join(', ')}. There are: ${ALL.join(', ')}`);
  process.exit(1);
}
const once = name =>
  new Promise(done => {
    const from = Date.now(),
      child = spawn(process.execPath, [path.join(__dirname, name + '.js')], { windowsHide: true });
    let out = '';
    for (const s of [child.stdout, child.stderr])
      s.on('data', d => {
        out += d;
      });
    child.on('close', code => done({ code, out, s: Math.round((Date.now() - from) / 1000) }));
  });
// Only a wait that ran out in a test with a window gets a second try, and the line says so: a test that needs it often is worth a look.
const again = [];
async function run(name) {
  let r = await once(name),
    tries = 1;
  if (r.code && windowed(name) && /Timeout \d+ms exceeded|waiting for (locator|selector|function)/i.test(r.out)) {
    const first = r.out.slice(-1500);
    r = await once(name);
    tries = 2;
    if (!r.code) again.push(name);
    else r.out = `${r.out}\nThe first try ended like this:\n${first}`;
  }
  console.log(
    `${r.code ? 'FAILED' : 'ok'} ${name}, ${r.s} s${tries > 1 ? (r.code ? ', twice' : ', on the second try after a wait ran out') : ''}${r.code ? '\n' + r.out.slice(-6000) : ''}`
  );
  return r.code;
}
// All at once is too much for the PC, and then a test fails because it had to wait and not because something is wrong.
const AT_ONCE = slow ? 1 : 8;
// The window opens what is built from app/.
if (!quick)
  execFileSync(process.execPath, [path.join(__dirname, '..', 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], {
    cwd: path.join(__dirname, '..'),
    stdio: 'inherit'
  });
(async () => {
  const list = (named.length ? named : ALL).filter(n => !quick || !windowed(n)),
    codes = [],
    left = [...list].reverse(); // the long ones are at the end, and go first
  await Promise.all(
    Array.from({ length: AT_ONCE }, async () => {
      while (left.length) codes.push(await run(left.shift()));
    })
  );
  if (again.length) console.log(`Needed a second try: ${again.join(', ')}.`);
  process.exit(codes.some(Boolean) ? 1 : 0);
})();
