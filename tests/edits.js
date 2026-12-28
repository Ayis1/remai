// Changing one line leaves every other byte alone, whatever the file is
// written in, and undo puts the exact bytes back. Usage: node tests/edits.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Edits, undo } = require('../lib/edits');
const { decode, encode } = require('../lib/files');
const { Shared } = require('../lib/shared');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-test-')), file = path.join(dir, 'a.txt'), keep = path.join(dir, 'undo', 'a.json');
const latin = t => Buffer.from(t, 'latin1'), wide = (t, swap) => { const b = Buffer.from('\ufeff' + t, 'utf16le'); return swap ? b.swap16() : b; };
// Puts `before` on disk, lets one block change it, and compares the bytes. Then undoes it.
const change = (before, old, now, after) => {
  fs.writeFileSync(file, before);
  const e = new Edits([{ path: file, bytes: before }]), wrong = e.take('', [{ file, old, now }]);
  assert.deepEqual(wrong, []); e.write(keep);
  assert.deepEqual(fs.readFileSync(file).toString('latin1'), after.toString('latin1'));
  undo(keep); assert.ok(fs.readFileSync(file).equals(before), 'undo gives the same bytes');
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

const old = latin('\xe6\n'); fs.writeFileSync(file, old);
const e = new Edits([{ path: file, bytes: old }]); assert.deepEqual(e.take('', [{ file, old: '\u00e6', now: '\u4f60' }]), []);
assert.throws(() => e.write(keep), /has no \u4f60/); assert.ok(fs.readFileSync(file).equals(old));
fs.writeFileSync(file, latin('\xe5\n')); const late = new Edits([{ path: file, bytes: old }]); late.take('', [{ file, old: '\u00e6', now: 'x' }]);
assert.throws(() => late.write(keep), /changed by someone else/); assert.ok(fs.readFileSync(file).equals(latin('\xe5\n')));
console.log('ok - what cannot be written, or was changed meanwhile, stays as it is');

// Changes from before this version were kept as text
fs.mkdirSync(path.dirname(keep), { recursive: true }); fs.writeFileSync(file, 'new \u00f8\n'); fs.writeFileSync(keep, JSON.stringify({ files: [{ path: file, before: 'old \u00f8\n', after: 'new \u00f8\n' }] }));
undo(keep); assert.equal(fs.readFileSync(file, 'utf8'), 'old \u00f8\n');
for (let i = 0; i < 256; i++) { const b = Buffer.from([0x41, i, 0xff]); assert.ok(encode(decode(b).text, decode(b)).equals(b), 'byte ' + i); }
const shared = new Shared(dir); shared.setFolders([dir]); fs.writeFileSync(file, latin('sm\xf8r\n')); fs.writeFileSync(path.join(dir, 'b.bin'), Buffer.from([1, 0, 2, 0, 0]));
assert.equal(shared.read('a.txt').text, 'sm\u00f8r\n'); assert.match(shared.grep('SM\u00d8R', { pattern: '*.txt' }).text, /a\.txt:1/); assert.throws(() => shared.read('b.bin'), /not a text file/);
console.log('ok - older undo files work, every byte survives, and reading and searching see the right characters\nall passed');
fs.rmSync(dir, { recursive: true, force: true });
