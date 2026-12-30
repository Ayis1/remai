// The rules of a project, and patterns for files. No window and no model.
// Usage: node tests/rules.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { fits, under } = require('../lib/globs');
const { Rules, documents } = require('../lib/rules');

const t = (f, yes, no) => {
  for (const y of yes) assert.ok(f(y), y);
  for (const n of no) assert.ok(!f(n), n);
};
t(fits('Source/**/Skill*.h'), ['C:\\x\\Source\\a\\b\\SkillA.h', 'Source/SkillB.h'], ['Source/a/Skill.cpp']);
t(under('Docs/'), ['Docs/a.md', 'docs\\b\\c.md', 'x/Docs/a.md'], ['Docs.md', 'MyDocs/a']);
t(under('Content/Data/**'), ['Content/Data/a.json', 'Content/Data/b/c'], ['x/Content/Data/a', 'Content/Database']);
t(under('/a.lock'), ['a.lock'], ['a.lock2']);
t(under('*.uasset'), ['x/y.uasset'], ['y.uasset.txt']);
assert.throws(() => under('/'));
console.log('ok - patterns');

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-'))),
  folder = path.join(root, 'game');
fs.mkdirSync(path.join(folder, 'Docs'), { recursive: true });
const doc = path.join(folder, 'Docs', 'MASTER.md');
fs.writeFileSync(
  doc,
  '# Game\r\nintro\r\n## How a **hit** is decided\r\nroll\r\n```\n# not a heading\n```\r\n### Deeper\r\ncrit\r\n## Other\r\nno\r\n'
);
fs.writeFileSync(path.join(folder, 'CLAUDE.md'), 'be good');
const open = () => new Rules(root, { id: 'p1', name: 'game', folder });
let r = open();
assert.deepEqual(r.give([]).text, '');
assert.deepEqual(r.stale(), []);
assert.equal(documents(folder)[0].file, 'CLAUDE.md');
assert.ok(documents(folder).some(d => d.file === 'Docs/MASTER.md'));
r.write(
  {
    add: [
      { kind: 'rule', text: 'All damage goes through\n DealHit.' },
      { kind: 'topic', name: 'Hits', file: 'Docs/MASTER.md', heading: '## how a hit is decided', when: ['Source/Combat/'] },
      { kind: 'limit', text: 'Docs/' }
    ]
  },
  'claude',
  'first draft'
);
r = open();
assert.deepEqual(
  r.items.map(i => i.id),
  ['R1', 'T2', 'L3']
);
let g = r.give([path.join(folder, 'Source', 'Combat', 'a.cpp')]);
assert.match(g.text, /- All damage goes through DealHit\..*roll.*# not a heading.*crit/s);
assert.ok(!/\bno\b\r?\n?<|Other/.test(g.text));
assert.deepEqual(g.topics, ['Hits']);
g = r.give([path.join(folder, 'a.cpp')]);
assert.deepEqual(g.topics, []);
assert.deepEqual(r.give([], ['hits']).topics, ['Hits']);
assert.throws(() => r.give([], ['nope']), /There are: Hits/);
assert.equal(r.limit(doc), 'Docs/');
assert.equal(r.limit(path.join(folder, 'a.cpp')), undefined);
console.log('ok - rules, topics and limits');

const count = r.items.length;
assert.throws(
  () =>
    r.write(
      { remove: ['R1'], add: [{ kind: 'rule', text: 'x'.repeat(999) }, ...Array(4).fill({ kind: 'rule', text: 'y'.repeat(999) })] },
      'claude',
      'big'
    ),
  /4000 fit/
);
assert.equal(open().items.length, count);
assert.throws(
  () => r.write({ add: [{ kind: 'topic', name: 'x', file: 'Docs/MASTER.md', heading: 'gone', when: [] }] }, 'claude'),
  /no heading/
);
assert.throws(
  () => r.write({ add: [{ kind: 'topic', name: 'x', file: '../out.md', heading: 'a', when: [] }] }, 'claude'),
  /not in the project|inside the project/
);
assert.throws(() => r.write({ change: [{ id: 'R9', text: 'a' }] }, 'claude'), /There is no R9/);
r.write({ change: [{ id: 'r1', text: 'New text.' }], remove: ['L3'] }, 'claude', 'better');
r = open();
assert.equal(r.core(), '- New text.');
assert.equal(r.limit(doc), undefined);
const better = r.data.log.at(-1).id;
r.undo(better);
r = open();
assert.match(r.core(), /DealHit/);
assert.equal(r.limit(doc), 'Docs/');
assert.deepEqual(
  r.items.map(i => i.id),
  ['R1', 'T2', 'L3']
);
r.write({ change: [{ id: 'R1', text: 'Mine.' }] }, 'you');
assert.throws(() => r.undo(r.data.log[0].id), /changed again/);
console.log('ok - all of a change or nothing, and each one can be undone');

assert.deepEqual(r.stale(), []);
fs.writeFileSync(path.join(folder, 'CLAUDE.md'), 'be better');
fs.writeFileSync(doc, '# Game\n');
assert.match(open().stale().join('\n'), /CLAUDE\.md changed.*no heading/s);
assert.match(open().give([], ['Hits']).problems[0], /no heading/);
r = open();
r.write({ remove: ['T2'], checked: true }, 'claude', 'gone');
assert.deepEqual(open().stale(), []);
console.log('ok - says when the documents went on\nall passed');
fs.rmSync(root, { recursive: true, force: true });
