// Undoing a part of what a job or a chat changed: one file, or one block in it.
// The file in undo/ keeps how each file was before and after. Which blocks were
// taken back is written there too, so what the file has to be now is always
// worked out from those two, and a block can be put back again.
const fs = require('fs');
const path = require('path');
const { spans } = require('./diff');
const { decode, encode, writeJson } = require('./files');

const same = (a, b) => (a && b ? a.equals(b) : a === b),
  bytesOf = f => (fs.existsSync(f) ? fs.readFileSync(f) : null);
const raw = (f, t) => (t == null ? null : Buffer.from(t, f.bytes ? 'base64' : 'utf8')); // older ones were kept as text
const rows = t => t.match(/[^\n]*\n|[^\n]+$/g) || [],
  bare = r => r.replace(/\r?\n$/, ''); // every line with its own end
const text = b => (b == null ? '' : decode(b).text);
const parts = (a, b) => spans(rows(a).map(bare), rows(b).map(bare));
const binary = t => t.slice(0, 8000).includes('\0');

// Lines put together. Only the last one may be without an end.
function join(list) {
  const end = list.find(r => r.endsWith('\n'))?.endsWith('\r\n') ? '\r\n' : '\n';
  return list.map((r, i) => (i < list.length - 1 && !r.endsWith('\n') ? r + end : r)).join('');
}

// What a file of the list has to be with these blocks taken back: bytes, or null for no file. undone: true for all of it, or numbers of blocks.
function state(f, undone = f.undone) {
  const before = raw(f, f.before),
    after = raw(f, f.after);
  if (undone === true) return before;
  if (!undone?.length) return after;
  const a = rows(text(before)),
    b = rows(text(after)),
    all = spans(a.map(bare), b.map(bare));
  if (all.every((_, k) => undone.includes(k))) return before;
  for (const [k, s] of [...all.entries()].reverse()) if (undone.includes(k)) b.splice(s.j, s.q - s.j, ...a.slice(s.i, s.p));
  return encode(join(b), decode(after || before));
}

// Takes a file or one block of it back, or puts it back in. blocks: what the screen shows, which has to be what is kept here.
function set(keep, name, blocks, block, on) {
  let kept;
  try {
    kept = JSON.parse(fs.readFileSync(keep, 'utf8'));
  } catch {
    throw new Error('What the files were before is not kept any more.');
  }
  const f = kept.files.find(f => f.path === name),
    short = path.basename(name);
  if (!f) throw new Error(`${short} is not kept here.`);
  const a = text(raw(f, f.before)),
    b = text(raw(f, f.after)),
    all = binary(a) || binary(b) ? [] : parts(a, b),
    whole = block == null;
  if (whole && f.mixed)
    throw new Error(
      `${short} also got changes from someone else while this job worked, so it cannot be undone as a whole. Undo its blocks one by one.`
    );
  if (!whole) {
    const x = rows(a).map(bare),
      y = rows(b).map(bare);
    if (
      all.length !== blocks.length ||
      !all.every((s, k) => x.slice(s.i, s.p).join('\n') === blocks[k].old && y.slice(s.j, s.q).join('\n') === blocks[k].now)
    )
      throw new Error('This change can only be undone file by file.');
  }
  const had = f.undone === true ? all.map((_, k) => k) : f.undone || [],
    next = whole
      ? on
      : had
          .filter(k => k !== block)
          .concat(on ? [block] : [])
          .sort((x, y) => x - y);
  const undone = Array.isArray(next) && next.length === all.length ? true : next === false || next.length === 0 ? undefined : next;
  const from = state(f),
    to = state(f, undone ?? []),
    disk = bytesOf(name),
    changed = () =>
      new Error(
        `${short} was changed again since, so ${whole ? 'undoing' : 'this block'} would ${whole ? 'lose that work' : 'not fit any more'}.`
      );
  let put = to;
  if (!same(disk, from)) {
    // somebody went on with the file, so only this place is touched, when it is still there
    if (whole || !disk || !from || !to) throw changed();
    const s = all[block],
      own = had.filter(k => k < block).reduce((n, k) => n + (all[k].p - all[k].i) - (all[k].q - all[k].j), s.j),
      was = had.includes(block),
      cur = rows(text(from)),
      size = was ? s.p - s.i : s.q - s.j;
    const top = cur.slice(Math.max(0, own - 3), own),
      low = cur.slice(own + size, own + size + 3),
      want = [...top, ...cur.slice(own, own + size), ...low].map(bare),
      now = rows(text(disk)),
      plain = now.map(bare),
      hits = [];
    for (let i = 0; i + want.length <= plain.length; i++) if (want.every((w, k) => plain[i + k] === w)) hits.push(i);
    if (hits.length !== 1 || !want.some(w => w.trim())) throw changed();
    const ends = new Set(text(disk).match(/\r?\n/g)),
      fresh = on ? rows(a).slice(s.i, s.p) : rows(b).slice(s.j, s.q); // the file may have other line ends by now
    now.splice(hits[0] + top.length, size, ...(ends.size === 1 ? fresh.map(r => bare(r) + [...ends][0]) : fresh));
    put = encode(join(now), decode(disk));
  }
  if (put == null) fs.rmSync(name, { force: true });
  else {
    fs.mkdirSync(path.dirname(name), { recursive: true });
    fs.writeFileSync(name, put);
  }
  if (undone === undefined) delete f.undone;
  else f.undone = undone;
  writeJson(keep, kept);
}
// The same list as if what was taken back had never been there.
const settled = f => {
  if (!f.undone) return f;
  const { undone, ...rest } = f,
    now = state(f);
  return { ...rest, bytes: true, before: raw(f, f.before)?.toString('base64') ?? null, after: now?.toString('base64') ?? null };
};

// What the user decided about a change on screen. to: kept, undone or back.
function review(keep, changes, name, block, to) {
  const f = changes?.find(f => f.path === name);
  if (!f || (block != null && !f.blocks[block])) return;
  if (to !== 'kept') set(keep, name, f.blocks, block, to === 'undone');
  for (const x of block == null ? [f, ...f.blocks] : [f.blocks[block]]) {
    delete x.kept;
    delete x.undone;
    if (to !== 'back') x[to] = true;
  }
  if (block != null)
    for (const k of ['kept', 'undone'])
      if (f.blocks.every(b => b[k])) f[k] = true;
      else delete f[k];
}
// In words, for Claude: what the user took back after the job.
const taken = changes =>
  (changes || []).flatMap(f =>
    f.undone
      ? [f.path]
      : f.blocks.some(b => b.undone)
        ? [
            `${f.path} at line ${f.blocks
              .filter(b => b.undone)
              .map(b => b.line)
              .join(', ')}`
          ]
        : []
  );
module.exports = { set, state, settled, review, taken };
