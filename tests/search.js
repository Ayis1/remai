// Finding files and lines in projects, and long results. No window and no model.
// Usage: node tests/search.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const { Shared } = require('../lib/shared');
const { Toolbox } = require('../lib/toolbox');
const { bothEnds } = require('../lib/files');

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
  repo = path.join(root, 'repo'),
  loose = path.join(root, 'loose'),
  data = path.join(root, 'data');
const put = (f, t = 'x') => {
  fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
  fs.writeFileSync(path.join(root, f), t);
};
fs.mkdirSync(data);
const shared = new Shared(data),
  git = (...a) => execFileSync('git', a, { cwd: repo, stdio: 'ignore' });
put('repo/.gitignore', 'made/\n*.log\n!keep.log\n');
put('repo/sub/.gitignore', 'own.txt\n');
for (const f of [
  'a.txt',
  'made/b.txt',
  'c.log',
  'keep.log',
  'sub/own.txt',
  'sub/d.txt',
  'dist/e.txt',
  'node_modules/f.txt',
  'gone.txt',
  '.env',
  'sm\u00f8r.txt'
])
  put('repo/' + f);
git('init', '-q');
git('add', '-f', 'a.txt', 'gone.txt', 'dist/e.txt', '.env');
fs.rmSync(path.join(repo, 'gone.txt'));
put('loose/g.txt');
put('loose/Saved/h.txt');
fs.mkdirSync(path.join(loose, 'inner'));
execFileSync('git', ['init', '-q'], { cwd: path.join(loose, 'inner') });
put('loose/inner/.gitignore', 'no.txt');
put('loose/inner/no.txt');
put('loose/inner/yes.txt');
shared.setFolders([repo]);
const names = p =>
  shared
    .find(p)
    .map(f => path.relative(root, f).replaceAll('\\', '/'))
    .sort();
assert.deepEqual(names('*.txt'), ['repo/a.txt', 'repo/dist/e.txt', 'repo/sm\u00f8r.txt', 'repo/sub/d.txt']);
assert.deepEqual(names('*.log'), ['repo/keep.log']);
assert.deepEqual(names('.env'), []);
shared.setFolders([loose]);
assert.deepEqual(names('*.txt'), ['loose/g.txt', 'loose/inner/yes.txt']);
console.log('ok - what git ignores is left out, and what it tracks is found');

put('loose/code.js', Array.from({ length: 100 }, (_, i) => (i % 10 ? `line ${i}` : `class Skill${i} {`)).join('\r\n'));
put('loose/two.js', 'class SkillX {\nclass SkillY {\nend');
let r = shared.grep('class \\w+\\d', { regex: true, pattern: '*.js' });
assert.equal(r.hits, 10);
assert.match(r.text, /^10 lines in 1 file\.\n.*code\.js:1: class Skill0/);
r = shared.grep('CLASS SKILL', { max: 3 });
assert.deepEqual([r.hits, r.files, r.shown], [12, 2, 3]);
assert.match(r.text, /^12 lines in 2 files, and these are the first 3\./);
r = shared.grep('Skill', { pattern: 'two.js', around: 1 });
assert.equal(r.text.split('\n').length, 4, 'lines are not shown twice');
assert.match(r.text, /two\.js:1: class SkillX.*two\.js:2: class SkillY.*two\.js:3- end/s);
r = shared.grep('Skill', { pattern: 'code.js', around: 1 });
assert.match(r.text, /code\.js:2- line 1\n--\n.*code\.js:10- line 9/);
assert.equal(shared.grep('nope').text, 'Nothing was found.');
assert.throws(() => shared.grep('(', { regex: true }), /not a regular expression/);
put('loose/bad.txt', 'a'.repeat(60) + '!');
const from = Date.now();
assert.throws(() => shared.grep('^(a+)+$', { regex: true, pattern: 'bad.txt' }), /takes too long/);
assert.ok(Date.now() - from < 9000);
console.log('ok - patterns, lines around a hit, and a true count');

assert.equal(bothEnds('short', 10), 'short');
const long = Array.from({ length: 5000 }, (_, i) => `row ${i}`).join('\n') + '\nERROR at the end',
  cut = bothEnds(long, 1000);
assert.ok(cut.length <= 1000);
assert.match(cut, /^row 0\n.*characters are left out here\]\nrow \d+\n.*ERROR at the end$/s);
(async () => {
  const box = { room: 26000, specs: [], offered: new Map(), step: 'step-1' };
  const tools = new Toolbox({ store: { root: data }, connectors: { call: async () => long } }),
    other = { kind: 'connector', tool: {} };
  const said = await tools.perform(other, {}, box);
  assert.ok(said.length <= 9000);
  assert.match(said, /5001 lines and is kept as result-1.*ERROR at the end$/s);
  assert.equal(box.specs[0].function.name, 'look_back');
  assert.equal(box.room, 26000 - said.length);
  const back = a => tools.perform(box.offered.get('look_back'), { result: 'result-1', ...a }, box);
  assert.match(await back({ text: 'ROW 4321' }), /^1 line\.\n4322: row 4321\n$/);
  assert.match(await back({ from_line: 3000 }), /^row 2999\n.*\[It goes on\. Read from line \d+ of 5001\.\]$/s);
  assert.match(await back({ from_line: 9999 }), /only 5001/);
  await assert.rejects(back({ result: '../x' }), /no such result/);
  await tools.perform(other, {}, box);
  assert.equal(box.specs.length, 1);
  assert.ok(box.room >= 0);
  console.log('ok - a long result keeps its end, and the rest can be searched\nall passed');
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
})().catch(e => {
  console.error('FAILED', e);
  process.exit(1);
});
