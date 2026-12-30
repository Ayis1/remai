// The parts under jobs that work by themselves: reading broken tool calls,
// noticing circles, keeping within memory, differences, the map and the separate copy.
// No window, no model. Usage: node tests/steps.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');

process.noDeprecation = true;
import('../app/screens/chat/calls.ts').then(c => {
  // A request while it is written, in the three ways models write one, cut off at every place
  const html = '<div>\n <p class="a">1, 2: {x}</p>\n</div>',
    q = '<|"|>';
  for (const raw of [
    `\n<function=show_app>\n<parameter=name>\nCalc\n</parameter>\n<parameter=html>\n${html}\n</parameter>\n</function>\n`,
    `call:show_app{name:${q}Calc${q},html:${q}${html}${q}}`,
    JSON.stringify({ name: 'show_app', arguments: { name: 'Calc', html } })
  ]) {
    assert.deepEqual(c.callsIn(raw), [{ tool: 'show_app', args: { name: 'Calc', html } }]);
    for (let i = 0; i < raw.length; i++) assert.ok(html.startsWith(c.callsIn(raw.slice(0, i))[0]?.args.html || ''), raw.slice(0, i));
  }
});
{
  // The setup of a connector in what the user wrote, in the ways makers write it down
  const { pasted } = require('../lib/pasted'),
    got = (...t) => pasted(t).map(e => [e.name, e.problem || e.setup.url || [e.setup.command, ...e.setup.args].join(' ')]),
    forma = ['forma', 'npx -y -p forma-3d forma-3d-mcp'],
    inner = '{ "command": "npx", "args": ["-y", "-p", "forma-3d", "forma-3d-mcp"] }';
  assert.deepEqual(got(`can you add this mcp so we can use\n\n{ "mcpServers": { "forma": ${inner} } }`), [forma]);
  assert.deepEqual(got('```json\n{ "servers": { "forma": ' + inner + ', } }\n``` thanks'), [forma]);
  assert.deepEqual(got(`add "forma": ${inner}`), [forma]);
  assert.deepEqual(got(`{ broken { "forma": ${inner} }`), [forma]);
  assert.deepEqual(got('add this mcp:\nclaude mcp add forma -- npx -y -p forma-3d forma-3d-mcp'), [forma]);
  assert.deepEqual(got('this mcp please\n`npx -y some-mcp`'), [['some-mcp', 'npx -y some-mcp']]);
  assert.deepEqual(got('add the connector https://mcp.linear.app/mcp.'), [['linear', 'https://mcp.linear.app/mcp']]);
  assert.deepEqual(
    got('what is an mcp? see https://github.com/a/forma-mcp', 'run npx create-app', '{ "a": { "b": 1 } }', 'function () { return {}; }'),
    []
  );
  assert.match(
    got('{ "mcpServers": { "x": { "command": "npx", "args": ["x"], "env": { "KEY": "<your key>" } } } }')[0][1],
    /KEY still has to be filled in/
  );
  assert.match(got('{ "x": { "url": "http://a.example/mcp" } }')[0][1], /https/);
  assert.match(got('{ "x": { "command": "npx", "args": ["a\\u202eb"] } }')[0][1], /cannot be seen/);
  const [a] = pasted([`{ "forma": ${inner} }`]),
    [b] = pasted([`{ "forma": { "command": "calc" } }`]);
  assert.notEqual(a.id, b.id, 'another command is another id');
}
const { spoken, meant, fit } = require('../lib/repair'),
  names = ['read_file', 'search_files', 'edit_file', 'run_check'];
const one = t => {
  const s = spoken(t, names);
  return s.calls.length === 1 ? [s.calls[0].function.name, s.calls[0].function.arguments, s.rest] : s.calls.length;
};
assert.deepEqual(one('I look.\n<tool_call>\n{"name": "read_file", "arguments": {"path": "a.js"}}\n</tool_call>'), [
  'read_file',
  { path: 'a.js' },
  'I look.'
]);
assert.deepEqual(
  one(
    '<tool_call>\n<function=read_file>\n<parameter=path>\na.js\n</parameter>\n<parameter=from_line>\n12\n</parameter>\n</function>\n</tool_call>'
  ),
  ['read_file', { path: 'a.js', from_line: 12 }, '']
);
assert.deepEqual(one('Next:\n```json\n{"name": "grep", "parameters": {"query": "x"}}\n```'), ['search_files', { query: 'x' }, 'Next:']);
assert.deepEqual(one('```tool_code\nread_file(path="a.js", from_line=3)\n```'), ['read_file', { path: 'a.js', from_line: 3 }, '']);
assert.deepEqual(one('{"name": "edit_file", "arguments": {"path": "C:\\Work\\a.js", "old": "a\nb", "new": "c",}}')[1], {
  path: 'C:\\Work\\a.js',
  old: 'a\nb',
  new: 'c'
});
assert.equal(one('A call looks like this:\n```json\n{"name": "read_file", "arguments": {}}\n```\nThat is how it works.'), 0);
assert.equal(one('```json\n{"name": "delete_all", "arguments": {}}\n```'), 0);
assert.equal(one('The answer is {"a": 1}'), 0);
assert.equal(one('```js\nrun(1)\n```'), 0);
assert.equal(meant('Read-File', names), 'read_file');
assert.equal(meant('functions.read_file', names), 'read_file');
assert.equal(meant('cat', names), 'read_file');
assert.equal(meant('format_disk', names), undefined);
const read = { properties: { path: { type: 'string' }, from_line: { type: 'integer' } }, required: ['path'] },
  find = { properties: { text: { type: 'string' }, pattern: { type: 'string' }, regex: { type: 'boolean' } }, required: ['text'] };
assert.deepEqual(fit({ file_path: 'a', StartLine: '4' }, read), { args: { path: 'a', from_line: 4 }, fixed: true, problem: '' });
assert.deepEqual(fit({ path: 'a' }, read), { args: { path: 'a' }, fixed: false, problem: '' });
assert.deepEqual(fit({ query: 'x', glob: '*.js', regex: 'true' }, find).args, { text: 'x', pattern: '*.js', regex: true });
assert.deepEqual(fit('{"arguments": {"wo": "a"}}', read).args, { path: 'a' });
assert.match(fit({}, read).problem, /path is missing.*from_line \(may be left out\)/);
console.log('ok - reads broken tool calls, and leaves answers alone');

const { Circles } = require('../lib/circles');
let files = 'a';
const c = new Circles(() => files);
assert.equal(c.see('run_check', {}, 'no', false), '');
assert.equal(c.see('run_check', {}, 'no', false), '');
assert.match(c.see('run_check', {}, 'no', false).hint, /3 times/);
files = 'b';
assert.equal(c.see('run_check', {}, 'no', false), '', 'after a change it is new');
files = 'a';
assert.match(c.see('run_check', {}, 'no', false).end, /circles/, 'back to the same files is a circle');
const e = new Circles(),
  said = [1, 2, 3, 4, 5, 6, 7].map(n => e.see('edit_file', { n }, 'wrong ' + n, true));
assert.ok(!said[2] && said[3].hint && said[6].end);
for (let n = 0; n < 500; n++) assert.equal(new Circles().see('read_file', { n }, n, false), '');
console.log('ok - circles get a hint and then an end, and progress never does');

const memory = require('../lib/memory'),
  task = { role: 'user', content: 'THE TASK' },
  long = [{ role: 'system', content: 's' }, task];
for (let n = 0; n < 12; n++)
  long.push(
    { role: 'assistant', content: '', tool_calls: [{ function: { name: 'edit_file', arguments: { path: 'a', new: 'y'.repeat(900) } } }] },
    { role: 'tool', tool_name: 'edit_file', content: `start${n} ${'x'.repeat(5000)} end${n}` }
  );
const list = [...long];
assert.ok(memory.size(list) > 12000);
assert.ok(memory.shorten(list, null, 8000));
assert.match(list[3].content, /^start0 x+\n\[.*left out.*\nx+ end0$/s);
assert.equal(list.at(-1).content.length, 5000 + 'start11  end11'.length);
assert.equal(long[3].content.length > 5000, true, 'the first list is as it was');
assert.equal(long[2].tool_calls[0].function.arguments.new.length, 900);
const parts = memory.split(long, task, 16000);
assert.equal(parts.task, task);
assert.ok(parts.tail[0].role !== 'tool' && parts.middle.length + parts.tail.length === 24 && !parts.middle.includes(task));
assert.ok(memory.transcript(parts.middle, 6000).length <= 6000);
console.log('ok - old results are shortened first, and the task always stays');

const { blocks } = require('../lib/diff');
assert.deepEqual(blocks('a\nb\nc\nd\n', 'a\nB\nc\nd\ne\n'), [
  { line: 2, old: 'b', now: 'B' },
  { line: 5, old: '', now: 'e' }
]);
assert.deepEqual(blocks(null, 'x\ny\n'), [{ line: 1, old: '', now: 'x\ny' }]);
assert.deepEqual(blocks('a\r\nb\r\n', 'a\nb\n'), []);
const { survey, draw } = require('../lib/map'),
  copy = require('../lib/copy');
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
  home = path.join(dir, 'game'),
  at = (...p) => path.join(home, ...p),
  put = (f, t) => {
    fs.mkdirSync(path.dirname(at(f)), { recursive: true });
    fs.writeFileSync(at(f), t);
  },
  text = f => fs.readFileSync(at(f), 'utf8');
const git = (...a) =>
  execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...a], {
    cwd: home,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  });
put('src/core.js', 'function hitPlayer() {}\nclass Sword {\n  swing(a) {\n  }\n}\n');
put('src/ui.js', 'const drawBar = () => hitPlayer();\nnew Sword();\n');
put('src/rare.py', 'def lonely_thing():\n    pass\n');
put('README.md', 'hi');
const map = survey(
  home,
  ['src/core.js', 'src/ui.js', 'src/rare.py', 'README.md'].map(f => at(f)),
  path.join(dir, 'map.json')
);
assert.equal(map[0].file, 'src/core.js');
assert.deepEqual(map[0].names, ['hitPlayer', 'Sword', 'swing']);
assert.match(draw(map), /its code files.*src\/core\.js: hitPlayer, Sword, swing\nsrc\/rare\.py: lonely_thing\nsrc\/ui\.js: drawBar/s);
assert.match(draw(map, { most: 40, about: 'the lonely_thing' }), /1 most used of 3.*rare\.py/s);
console.log('ok - differences, and a map with the most used files');

assert.match(copy.cannot(home), /not a git/);
git('init', '-q', '-b', 'main');
assert.match(copy.cannot(home), /no commit/);
git('config', 'user.name', 'T');
git('config', 'user.email', 't@example.com');
git('config', 'core.autocrlf', 'false');
put('.gitignore', 'node_modules/\n.env\n');
put('a.txt', 'one\ntwo\nthree\nfour\nfive\nsix\n');
git('add', '.');
git('commit', '-q', '-m', 'first');
assert.equal(copy.cannot(home), '');
put('node_modules/kit/index.js', 'real');
put('.env', 'KEY=1');
put('new.txt', 'loose');
put('src/ui.js', 'changed');
fs.rmSync(at('README.md'));
const w = copy.make(home, path.join(dir, 'copies', 'x')),
  inCopy = f => path.join(w.folder, f);
assert.equal(fs.readFileSync(inCopy('src/ui.js'), 'utf8'), 'changed', 'with what is not committed yet');
assert.ok(fs.existsSync(inCopy('new.txt')) && !fs.existsSync(inCopy('README.md')) && !fs.existsSync(inCopy('.env')));
assert.equal(fs.readFileSync(inCopy('node_modules/kit/index.js'), 'utf8'), 'real');
const B = t => Buffer.from(t),
  was = B(text('a.txt')),
  now = B(text('a.txt').replace('one', 'ONE'));
put('a.txt', text('a.txt').replace('six', 'SIX'));
let r = copy.bring(
  home,
  [
    { rel: 'a.txt', before: was, after: now },
    { rel: 'made.txt', before: null, after: B('m') }
  ],
  w.branch
);
assert.equal(text('a.txt'), 'ONE\ntwo\nthree\nfour\nfive\nSIX\n', 'both changes are there');
assert.equal(text('made.txt'), 'm');
assert.equal(r.files.length, 2);
put('a.txt', 'other\ntwo\nthree\nfour\nfive\nsix\n');
r = copy.bring(
  home,
  [
    { rel: 'b.txt', before: null, after: B('b') },
    { rel: 'a.txt', before: was, after: now }
  ],
  w.branch
);
assert.match(r.why, /a\.txt was changed by someone else/);
assert.ok(!fs.existsSync(at('b.txt')), 'all of it or nothing');
assert.match(text('a.txt'), /^other/);
assert.match(copy.bring(home, [{ rel: 'b.txt', before: null, after: B('b') }], 'refs/heads/else').why, /another branch/);
copy.remove(home, w.dir);
assert.ok(!fs.existsSync(w.dir));
assert.equal(text('node_modules/kit/index.js'), 'real', 'nothing is deleted through the link');
assert.equal(git('worktree', 'list').trim().split('\n').length, 1);
git('add', 'new.txt');
assert.deepEqual(copy.unsaved(home, [at('made.txt'), at('src/core.js')]), [at('made.txt')]);
const done = copy.commit(home, [at('made.txt')], 'Made it');
assert.match(done.name, /^\w{7}/);
assert.equal(git('show', '--name-only', '--format=%s', 'HEAD').trim(), 'Made it\n\nmade.txt');
assert.match(git('status', '--porcelain'), /A {2}new\.txt/, 'what was ready to commit still is');
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
console.log("ok - a separate copy, and the way back without losing anybody's work\nall passed");

// Old token views go, replies stay.
{
  const fs = require('fs'),
    os = require('os'),
    path = require('path'),
    assert = require('assert'),
    { Store } = require('../lib/store');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-tidy-')),
    store = new Store(root),
    id = n => `00000000-0000-4000-8000-00000000000${n}`,
    DAY = 864e5,
    now = Date.now();
  const keep = c => {
    store.items.set(c.id, c);
    store.save(c);
  };
  keep({
    id: id(1),
    title: 'chat',
    messages: [
      { role: 'assistant', id: id(2), content: 'a' },
      { role: 'assistant', id: id(3), content: 'b' }
    ]
  });
  keep({
    id: id(4),
    title: 'job',
    job: { state: 'done' },
    messages: [
      { role: 'assistant', id: id(5), content: 'c' },
      { role: 'assistant', id: id(6), content: 'd' }
    ]
  });
  const put = (n, days) => {
    store.saveTrace({ id: id(n), tokens: [] });
    fs.utimesSync(store.traceFile(id(n)), new Date(now - days * DAY), new Date(now - days * DAY));
  };
  put(2, 20); // a chat keeps it for 60 days
  put(3, 61);
  put(5, 13); // a job for 14
  put(6, 15);
  put(7, 2); // of a chat that is gone
  put(8, 0.5); // too new to tell
  assert.equal(store.tidy(now), 3);
  assert.deepEqual(
    fs.readdirSync(store.traces).sort(),
    [id(2), id(5), id(8)].map(n => n + '.json')
  );
  assert.equal(new Store(root).get(id(4)).messages.length, 2, 'the replies stay');
  console.log('ok - token views of old replies are removed, the replies stay');
}
