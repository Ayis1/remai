// Runs the tests, each as a program of its own, and shows only what went wrong.
// Usage: node tests/all.js [names] [--one-by-one]
const { spawn, execFileSync } = require('child_process');
const path = require('path');

const ALL = ['look', 'advise', 'edits', 'fit', 'begin', 'claude', 'partly', 'tidy', 'commands', 'rules', 'search', 'judge', 'steps', 'engine', 'jobs', 'work', 'plan', 'handover', 'queue', 'times', 'controls', 'chat', 'models', 'library', 'tools', 'web', 'unreal', 'both', 'bridge', 'aware', 'ui'];
const args = process.argv.slice(2), named = args.filter(a => !a.startsWith('--')), slow = args.includes('--one-by-one');
const unknown = named.filter(n => !ALL.includes(n)); if (unknown.length) { console.error(`There is no test called ${unknown.join(', ')}. There are: ${ALL.join(', ')}`); process.exit(1); }
const run = name => new Promise(done => {
  const from = Date.now(), child = spawn(process.execPath, [path.join(__dirname, name + '.js')], { windowsHide: true });
  let out = ''; for (const s of [child.stdout, child.stderr]) s.on('data', d => { out += d; });
  child.on('close', code => { console.log(`${code ? 'FAILED' : 'ok'} ${name}, ${Math.round((Date.now() - from) / 1000)} s${code ? '\n' + out.slice(-6000) : ''}`); done(code); });
});
// All at once is too much for the PC, and then a test fails because it had to wait and not because something is wrong.
const AT_ONCE = slow ? 1 : 8;
// The window opens what is built from app/.
execFileSync(process.execPath, [path.join(__dirname, '..', 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'], { cwd: path.join(__dirname, '..'), stdio: 'inherit' });
(async () => {
  const list = named.length ? named : ALL, codes = [], left = [...list].reverse(); // the long ones are at the end, and go first
  await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (left.length) codes.push(await run(left.shift())); }));
  process.exit(codes.some(Boolean) ? 1 : 0);
})();
