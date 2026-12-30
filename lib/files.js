// @ts-check
// The app and Claude's sessions read and write the same files. Windows refuses
// to replace a file while another program is reading it, so a save waits for
// that to be over instead of failing.
const fs = require('fs');
const crypto = require('crypto');

const nap = new Int32Array(new SharedArrayBuffer(4));
function patient(work, tries = 60) {
  for (let i = 1; ; i++) {
    try {
      return work();
    } catch (e) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || i >= tries) throw e;
      Atomics.wait(nap, 0, 0, Math.min(2 + i, 25) * (0.5 + Math.random())); // about a second in all
    }
  }
}
function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  try {
    patient(() => fs.renameSync(tmp, file));
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}
// Read, change and write as one step. Several programs change the same small files, and without this the
// later one writes back what it read before the other one saved, so a change is lost without a sign.
// fn gets what is in the file, or `or` when there is none, and returns what to write. Returning undefined writes nothing.
function change(file, fn, or = {}) {
  const lock = file + '.lock';
  for (let i = 0; ; i++) {
    try {
      fs.closeSync(fs.openSync(lock, 'wx'));
      break;
    } catch (e) {
      if (e.code !== 'EEXIST' && e.code !== 'EPERM' && e.code !== 'EACCES') throw e;
      let age = 0;
      try {
        age = Date.now() - fs.statSync(lock).mtimeMs;
      } catch {
        continue; // it was just given back
      }
      // Whoever holds it is done within milliseconds. An old one was left by a program that was ended.
      if (age > 5000 || i > 400) fs.rmSync(lock, { force: true });
      else Atomics.wait(nap, 0, 0, 5 + Math.random() * 10);
    }
  }
  try {
    let data = or;
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      /* none yet, or not readable: begin from what was passed */
    }
    const next = fn(data);
    if (next !== undefined) writeJson(file, next);
    return next;
  } finally {
    fs.rmSync(lock, { force: true });
  }
}
// Text files as bytes and back. What a file is written in is remembered, so
// that a change to one line leaves every other byte as it was.
const HIGH =
  '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178'; // bytes 80 to 9f in Windows-1252
const starts = (b, ...bytes) => bytes.every((v, i) => b[i] === v);
function decode(b) {
  if (starts(b, 0xef, 0xbb, 0xbf)) return { text: b.toString('utf8', 3), code: 'utf8', mark: true };
  if (starts(b, 0xff, 0xfe)) return { text: b.toString('utf16le', 2), code: 'utf16le', mark: true };
  if (starts(b, 0xfe, 0xff) && b.length % 2 === 0)
    return { text: Buffer.from(b).swap16().toString('utf16le', 2), code: 'utf16be', mark: true };
  const text = b.toString('utf8');
  if (Buffer.from(text).equals(b)) return { text, code: 'utf8' };
  return { text: b.toString('latin1').replace(/[\x80-\x9f]/g, c => HIGH[c.charCodeAt(0) - 0x80]), code: 'windows-1252' };
}
/** @param {string} text @param {{ code: string, mark?: boolean }} how */
function encode(text, { code, mark } = { code: 'utf8' }) {
  if (code === 'utf8') return Buffer.from((mark ? '\ufeff' : '') + text);
  if (code !== 'windows-1252') {
    const b = Buffer.from('\ufeff' + text, 'utf16le');
    return code === 'utf16be' ? b.swap16() : b;
  }
  return Buffer.from(
    Array.from(text, c => {
      const at = HIGH.indexOf(c),
        n = at < 0 ? c.codePointAt(0) : 0x80 + at;
      if (n > 255 || (at < 0 && n >= 0x80 && n < 0xa0))
        throw new Error(`The file is written in Windows-1252, which has no ${c}. Write it without that character.`);
      return n;
    })
  );
}
// The beginning and the end of a long text, because the reason for an error often stands last.
function bothEnds(text, limit, note = n => `[${n.toLocaleString('en-US')} characters are left out here]`) {
  if (text.length <= limit) return text;
  const words = `\n${note(text.length - limit)}\n`,
    room = Math.max(0, limit - words.length),
    top = Math.floor(room * 0.4),
    low = room - top;
  const a = text.slice(0, top),
    b = low ? text.slice(-low) : '',
    line = s => (s.length > 200 ? s : null);
  // Whole lines, when that costs little.
  const cutA = a.lastIndexOf('\n'),
    cutB = b.indexOf('\n');
  return (line(a) && cutA > top * 0.8 ? a.slice(0, cutA) : a) + words + (line(b) && cutB >= 0 && cutB < low * 0.2 ? b.slice(cutB + 1) : b);
}
// How much room a text takes in the memory of a model, in characters of ordinary text. Every digit is a token
// of its own, and so is the sign before it, so a log or a table takes far more than its length says.
const weight = text => {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      n++;
      const b = text.charCodeAt(i - 1);
      if ((b >= 33 && b <= 47) || b === 58) n++;
    }
  }
  return Math.round(text.length + n * 2.2);
};
// What the user always allows is this tool as it was then. One that changed asks again.
const keyOf = (server, t) =>
  `${server}/${t.name}/${crypto
    .createHash('sha256')
    .update(JSON.stringify([t.name, t.description, t.inputSchema, t.annotations]))
    .digest('hex')
    .slice(0, 16)}`;
module.exports = { weight, keyOf, bothEnds, writeJson, change, patient, decode, encode };
