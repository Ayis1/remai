// Undoing one file or one block of a change, and the order of the queue. No app
// and no model. Usage: node tests/partly.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { review, state, settled, taken } = require('../lib/partly');
const { undo } = require('../lib/edits');
const { blocks } = require('../lib/diff');
const { decode } = require('../lib/files');
const { Line } = require('../lib/line');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')),
  keep = path.join(root, 'undo.json'),
  b64 = b => (b == null ? null : Buffer.from(b).toString('base64'));
const at = f => path.join(root, f),
  read = f => fs.readFileSync(at(f));
const show = list =>
  list.map(([f, a, b]) => ({
    path: at(f),
    made: a == null,
    blocks: blocks(a == null ? '' : decode(Buffer.from(a)).text, b == null ? '' : decode(Buffer.from(b)).text)
  }));
const start = list => {
  for (const [f, , b] of list)
    if (b == null) fs.rmSync(at(f), { force: true });
    else fs.writeFileSync(at(f), b);
  fs.writeFileSync(keep, JSON.stringify({ files: list.map(([f, a, b]) => ({ path: at(f), bytes: true, before: b64(a), after: b64(b) })) }));
  return show(list);
};

(async () => {
  // Mixed line ends, an old encoding and no end at the last line: every byte that is not part of the block stays.
  const was = Buffer.concat([Buffer.from('one\r\ntwo\nthree\r\nfour\r\nfive\r\nsix '), Buffer.from([0xe6]), Buffer.from('\r\nseven')]),
    now = Buffer.concat([
      Buffer.from('ONE\r\ntwo\nthree\r\nnew\r\nfour\r\nfive\r\nsix '),
      Buffer.from([0xe6]),
      Buffer.from('\r\nSEVEN\r\neight')
    ]);
  let c = start([['a.txt', was, now]]);
  assert.equal(c[0].blocks.length, 3);
  review(keep, c, at('a.txt'), 1, 'undone');
  assert.equal(read('a.txt').toString('latin1'), now.toString('latin1').replace('new\r\n', ''));
  assert.ok(c[0].blocks[1].undone && !c[0].undone);
  assert.match(taken(c)[0], /a\.txt at line 4$/);
  review(keep, c, at('a.txt'), 0, 'undone');
  review(keep, c, at('a.txt'), 1, 'back');
  assert.equal(read('a.txt').toString('latin1'), now.toString('latin1').replace('ONE', 'one'));
  review(keep, c, at('a.txt'), 1, 'undone');
  review(keep, c, at('a.txt'), 2, 'undone');
  assert.ok(read('a.txt').equals(was), 'all blocks undone is the old file, byte by byte');
  assert.equal(c[0].undone, true);
  review(keep, c, at('a.txt'), null, 'back');
  assert.ok(read('a.txt').equals(now));
  review(keep, c, at('a.txt'), 0, 'undone');
  undo(keep);
  assert.ok(read('a.txt').equals(was), 'the whole job can still be undone after a part of it');
  assert.ok(!fs.existsSync(keep));
  // The other places, whatever is undone in which order, are what they would be without it.
  const a = 'a\nb\nc\nd\ne\nf\ng\nh\n',
    b = 'A\nb\nd\nx\ny\ne\nf\nG\nh\ni\n',
    n = blocks(a, b).length;
  for (let m = 0; m < 1 << n; m++) {
    c = start([['m.txt', a, b]]);
    const list = [...Array(n).keys()].filter(k => (m >> k) & 1);
    for (const k of m % 2 ? list : list.reverse()) review(keep, c, at('m.txt'), k, 'undone');
    const text = read('m.txt').toString();
    assert.deepEqual(
      blocks(a, text).map(x => [x.old, x.now]),
      blocks(a, b)
        .filter((_, k) => !((m >> k) & 1))
        .map(x => [x.old, x.now])
    );
  }
  console.log('ok - one block is taken back and put in again, and every other byte stays');

  c = start([
    ['n.txt', null, 'new\n'],
    ['gone.txt', 'old\n', null],
    ['p.bin', Buffer.from([0, 1, 2]), Buffer.from([0, 3])]
  ]);
  review(keep, c, at('n.txt'), null, 'undone');
  assert.ok(!fs.existsSync(at('n.txt')));
  review(keep, c, at('n.txt'), null, 'back');
  assert.equal(read('n.txt').toString(), 'new\n');
  review(keep, c, at('gone.txt'), 0, 'undone');
  assert.equal(read('gone.txt').toString(), 'old\n');
  review(keep, c, at('p.bin'), null, 'undone');
  assert.deepEqual([...read('p.bin')], [0, 1, 2]);
  c = start([['a.txt', 'x\n1\n2\n3\n4\n5\n6\n7\ny\n', 'X\n1\n2\n3\n4\n5\n6\n7\nY\n']]);
  review(keep, c, at('a.txt'), 0, 'kept');
  assert.ok(c[0].blocks[0].kept && !c[0].kept);
  assert.equal(read('a.txt')[0], 88);
  fs.writeFileSync(at('a.txt'), 'mine\r\nX\r\n1\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7\r\nY\r\n');
  assert.throws(() => review(keep, c, at('a.txt'), null, 'undone'), /changed again since/);
  assert.ok(!c[0].undone);
  review(keep, c, at('a.txt'), 0, 'undone');
  assert.equal(
    read('a.txt').toString(),
    'mine\r\nx\r\n1\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7\r\nY\r\n',
    'in a file somebody went on with, only that place changes'
  );
  fs.writeFileSync(at('a.txt'), 'nothing of it\n');
  assert.throws(() => review(keep, c, at('a.txt'), 1, 'undone'), /changed again since/);
  assert.equal(read('a.txt').toString(), 'nothing of it\n');
  assert.throws(() => undo(keep), /changed again/);
  const f = JSON.parse(fs.readFileSync(keep, 'utf8')).files[0];
  assert.equal(Buffer.from(settled(f).after, 'base64').toString(), state(f).toString());
  assert.equal(settled(f).undone, undefined);
  console.log('ok - work somebody did later is never lost');

  const line = new Line(root),
    t = Date.now(),
    order = () =>
      line
        .waiting()
        .map(x => x.id)
        .join('');
  for (const [i, id] of ['a', 'b', 'c', 'd'].entries()) line.reserve({ at: t + i, id });
  line.move('d', 'a');
  assert.equal(order(), 'dabc');
  line.move('d', 'c');
  assert.equal(order(), 'abdc');
  line.move('a');
  assert.equal(order(), 'bdca');
  line.move('a', 'nobody');
  line.move('nobody', 'a');
  assert.equal(order(), 'bdca');
  line.reserve({ at: Date.now() + 5, id: 'e' });
  assert.equal(order(), 'bdcae', 'a new job stands behind those that were moved');
  line.reserve({ at: t + 50, id: 'chat', rank: 0 });
  assert.match(line.first(), /chat$/);
  line.pause(true);
  assert.match(line.first(), /chat$/);
  line.drop({ at: t + 50, id: 'chat', rank: 0 });
  assert.equal(line.first(), null);
  assert.ok(line.chatWaits());
  let got = false;
  const turn = line.take({ id: 'b', at: t + 1 }).then(end => {
    got = true;
    return end;
  });
  await new Promise(r => setTimeout(r, 500));
  assert.ok(!got);
  line.pause(false);
  await (
    await turn
  )();
  assert.ok(line.slept > 200);
  assert.match(line.first(), /-d$/);
  console.log('ok - the line can be put in another order and paused, and chats go on');
  fs.rmSync(root, { recursive: true, force: true });
  console.log('all passed');
  process.exit(0);
})().catch(e => {
  console.error('FAILED', e);
  process.exit(1);
});
