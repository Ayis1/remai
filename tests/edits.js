// Changing one line leaves every other byte alone, whatever the file is
// written in, and undo puts the exact bytes back. Usage: node tests/edits.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Edits, undo } = require('../lib/edits');
const { decode, encode } = require('../lib/files');
const { Shared } = require('../lib/shared');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')),
  file = path.join(dir, 'a.txt'),
  keep = path.join(dir, 'undo', 'a.json');
const latin = t => Buffer.from(t, 'latin1'),
  wide = (t, swap) => {
    const b = Buffer.from('\ufeff' + t, 'utf16le');
    return swap ? b.swap16() : b;
  };
// Puts `before` on disk, lets one block change it, and compares the bytes. Then undoes it.
const change = (before, old, now, after) => {
  fs.writeFileSync(file, before);
  const e = new Edits([{ path: file, bytes: before }]),
    wrong = e.take('', [{ file, old, now }]);
  assert.deepEqual(wrong, []);
  e.write(keep);
  assert.deepEqual(fs.readFileSync(file).toString('latin1'), after.toString('latin1'));
  undo(keep);
  assert.ok(fs.readFileSync(file).equals(before), 'undo gives the same bytes');
};
change(latin('// bl\xe5b\xe6r \x80\r\nint a;\r\n'), 'int a;', 'int \u00f8;', latin('// bl\xe5b\xe6r \x80\r\nint \xf8;\r\n'));
change(Buffer.from('\ufeffint a;\nint b;\n'), 'int a;', 'int c;', Buffer.from('\ufeffint c;\nint b;\n'));
for (const swap of [false, true]) change(wide('caf\u00e9\r\nx\r\n', swap), 'x', 'y\nz', wide('caf\u00e9\r\ny\r\nz\r\n', swap));
console.log('ok - every kind of text keeps its characters');

change(latin('a\r\nb\nc\r\nd\n'), 'b', 'B', latin('a\r\nB\nc\r\nd\n'));
change(latin('a\r\nb\nc\r\nd\n'), 'a\nb\nc', 'a\nnew\nb\nC', latin('a\r\nnew\nb\r\nC\nd\n'));
change(latin('a\r\nb\nc\r\nd\n'), 'a\nb\nc\nd', 'a\nc\nd', latin('a\r\nc\r\nd\n'));
change(latin('a\r\nb\r\nend'), 'end', 'end\nmore', latin('a\r\nb\r\nend\r\nmore'));
change(latin('a\r\nb\r\nend'), 'b\nend', 'b', latin('a\r\nb'));
change(latin('a\nb'), 'b', '', latin('a'));
change(latin('one  \ntwo\nthree\n'), 'one\ntwo', 'one\n2', latin('one  \n2\nthree\n'));
change(latin('one  \ntwo\n'), 'one  \ntwo', 'one\ntwo', latin('one\ntwo\n'));
console.log('ok - every line keeps its own end');

const old = latin('\xe6\n');
fs.writeFileSync(file, old);
// A part of a line is enough when it stands in one place. Other spaces are not taken, but shown.
{
  const text = 'a(1);\r\n  for (x) sum += one(x);\r\n    two(x);\r\ntwo(y);',
    two = file + '.part',
    go = (old, now) => {
      fs.writeFileSync(two, text);
      const t = new Edits([{ path: two, bytes: Buffer.from(text) }]),
        wrong = t.take('', [{ file: two, old, now }]);
      if (!wrong.length) t.write(two + '.undo');
      return wrong[0]?.why || fs.readFileSync(two, 'utf8');
    };
  assert.equal(go('sum += one(x);', 'sum += one(x) * 2;'), text.replace('one(x)', 'one(x) * 2'));
  assert.equal(go('a(', 'b('), text.replace('a(', 'b('));
  assert.equal(go('one(x);\n    two(x)', 'one(x);\n    three(x)'), text.replace('two(x)', 'three(x)'));
  assert.equal(go(' += one(x)', ''), text.replace(' += one(x)', ''));
  assert.equal(go('(y);', '(z);'), text.replace('(y)', '(z)'));
  assert.match(go('two(', 'x('), /2 times/);
  assert.match(go('      two(x);\n', 'x'), /not in .*The spaces are different.*exactly:\n {4}two\(x\);$/s);
  assert.match(go('zero()', 'x'), /not in [^]*zero\(\)$/);
  assert.equal(go('two(x);\n', 'four(x);\n'), text.replace('two(x)', 'four(x)'));
}
const e = new Edits([{ path: file, bytes: old }]);
assert.deepEqual(e.take('', [{ file, old: '\u00e6', now: '\u4f60' }]), []);
assert.throws(() => e.write(keep), /has no \u4f60/);
assert.ok(fs.readFileSync(file).equals(old));
fs.writeFileSync(file, latin('\xe5\n'));
const late = new Edits([{ path: file, bytes: old }]);
late.take('', [{ file, old: '\u00e6', now: 'x' }]);
assert.throws(() => late.write(keep), /changed by someone else/);
assert.ok(fs.readFileSync(file).equals(latin('\xe5\n')));
console.log('ok - what cannot be written, or was changed meanwhile, stays as it is');

// Changes from before this version were kept as text
fs.mkdirSync(path.dirname(keep), { recursive: true });
fs.writeFileSync(file, 'new \u00f8\n');
fs.writeFileSync(keep, JSON.stringify({ files: [{ path: file, before: 'old \u00f8\n', after: 'new \u00f8\n' }] }));
undo(keep);
assert.equal(fs.readFileSync(file, 'utf8'), 'old \u00f8\n');
for (let i = 0; i < 256; i++) {
  const b = Buffer.from([0x41, i, 0xff]);
  assert.ok(encode(decode(b).text, decode(b)).equals(b), 'byte ' + i);
}
const shared = new Shared(dir);
shared.setFolders([dir]);
fs.writeFileSync(file, latin('sm\xf8r\n'));
fs.writeFileSync(path.join(dir, 'b.bin'), Buffer.from([1, 0, 2, 0, 0]));
assert.equal(shared.read('a.txt').text, 'sm\u00f8r\n');
assert.match(shared.grep('SM\u00d8R', { pattern: '*.txt' }).text, /a\.txt:1/);
assert.throws(() => shared.read('b.bin'), /not a text file/);
console.log('ok - older undo files work, every byte survives, and reading and searching see the right characters\nall passed');
fs.rmSync(dir, { recursive: true, force: true });

// Several programs change one small file at the same moment, and no change is lost.
(async () => {
  const fs = require('fs'),
    os = require('os'),
    path = require('path'),
    assert = require('assert'),
    { spawn } = require('child_process');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'remai-lock-')), 'count.json');
  const code = `const { change } = require(${JSON.stringify(path.join(__dirname, '..', 'lib', 'files'))}); for (let i = 0; i < 150; i++) change(${JSON.stringify(file)}, d => ({ n: (d.n || 0) + 1 }));`;
  await Promise.all(
    Array.from({ length: 6 }, () => new Promise(done => spawn(process.execPath, ['-e', code], { stdio: 'inherit' }).on('close', done)))
  );
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).n, 900);
  assert.ok(!fs.existsSync(file + '.lock'));
  console.log('ok - six programs change one file 900 times and nothing is lost');
})();
