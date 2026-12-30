// Runs the project's own formatter on files a model changed, and keeps what it
// does only around those changes. A file that was never formatted would
// otherwise come back changed from top to bottom, with the real change lost in it.
const fs = require('fs');
const path = require('path');
const { spans } = require('./diff');
const { fits } = require('./globs');
const { decode, encode } = require('./files');
const { shell } = require('./run');

const LIMIT = 60000;
const same = (a, b) => (a && b ? a.equals(b) : a === b),
  rows = t => t.match(/[^\n]*\n|[^\n]+$/g) || [],
  bare = r => r.replace(/\r?\n$/, '');
const text = b => (b == null ? '' : decode(b).text);

// Those places of `tidied` that touch a line that was changed between `before` and `after`. all: there are no others.
function near(before, after, tidied) {
  const a = rows(text(before)),
    b = rows(text(after)),
    t = rows(text(tidied)),
    mine = spans(a.map(bare), b.map(bare)),
    all = spans(b.map(bare), t.map(bare)),
    keep = all.filter(s => mine.some(m => s.i <= m.q && s.p >= m.j));
  if (keep.length === all.length) return { all: true, bytes: tidied };
  for (const s of keep.reverse()) b.splice(s.i, s.p - s.i, ...t.slice(s.j, s.q));
  return { all: false, bytes: keep.length ? encode(b.join(''), decode(after)) : after };
}
const matches = (f, folder, how) => {
  const rel = path.relative(folder, f).replaceAll('\\', '/');
  return !/["%]/.test(f) && how.files.some(p => fits(p)(rel));
};

// list: [{ path, before, after }] as bytes, already on disk. how: { command, files }.
// Returns { done: [{ path, after }], problem }. Whatever goes wrong, the files are as they were.
async function tidy(list, folder, how, signal) {
  const mine = how?.command ? list.filter(f => f.after != null && !same(f.before, f.after) && matches(f.path, folder, how)) : [];
  if (!mine.length) return { done: [] };
  const read = f => {
      try {
        return fs.readFileSync(f.path);
      } catch {
        return null;
      }
    },
    back = l => {
      for (const f of l) if (!same(read(f), f.after)) fs.writeFileSync(f.path, f.after);
    };
  if (mine.some(f => !same(read(f), f.after)))
    return { done: [], problem: 'Somebody else changed a file meanwhile, so nothing was tidied.' };
  const limit = AbortSignal.timeout(LIMIT),
    run = async l => {
      const names = l.map(f => `"${f.path}"`).join(' '),
        line = how.command.includes('{files}') ? how.command.replaceAll('{files}', names) : `${how.command} ${names}`;
      try {
        const r = await shell(line, { cwd: folder, signal: signal ? AbortSignal.any([signal, limit]) : limit });
        return r.code === 0
          ? ''
          : r.lines
              .filter(l => l.trim())
              .slice(-3)
              .join(' ')
              .slice(0, 300) || `It ended with ${r.code}.`;
      } catch {
        return signal?.aborted ? 'It was stopped.' : 'It took more than a minute.';
      }
    };
  try {
    const wrong = await run(mine);
    if (wrong) {
      back(mine);
      return { done: [], problem: wrong };
    }
    const out = mine.map(f => {
      const full = read(f);
      return {
        ...f,
        full,
        ...(full && decode(full).code === decode(f.after).code ? near(f.before, f.after, full) : { all: true, bytes: f.after })
      };
    });
    // A place taken out of its surroundings has to come to the same in the end, or it does not belong by itself.
    const part = out.filter(f => !f.all && !same(f.bytes, f.after));
    for (const f of out) if (!same(f.full, f.bytes)) fs.writeFileSync(f.path, f.bytes);
    if (part.length) {
      const failed = await run(part);
      for (const f of part) {
        if (failed || !same(read(f), f.full)) f.bytes = f.after;
        fs.writeFileSync(f.path, f.bytes);
      }
    }
    return { done: out.filter(f => !same(f.bytes, f.after)).map(f => ({ path: f.path, after: f.bytes })) };
  } catch (e) {
    back(mine);
    return { done: [], problem: e.message };
  }
}
// Formatters this project probably uses.
function likely(folder) {
  const has = f => fs.existsSync(path.join(folder, f)),
    out = [];
  let pkg = {};
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  } catch {
    /* not a Node project */
  }
  const uses = n => pkg.dependencies?.[n] || pkg.devDependencies?.[n],
    web = ['*.js', '*.jsx', '*.ts', '*.tsx', '*.mjs', '*.cjs', '*.css', '*.json'];
  if (uses('prettier')) out.push({ command: 'npx --no-install prettier --write {files}', files: web });
  if (uses('@biomejs/biome')) out.push({ command: 'npx --no-install biome format --write {files}', files: web });
  if (has('.clang-format')) out.push({ command: 'clang-format -i {files}', files: ['*.cpp', '*.h', '*.c', '*.hpp', '*.cc'] });
  if (has('Cargo.toml')) out.push({ command: 'rustfmt {files}', files: ['*.rs'] });
  if (has('go.mod')) out.push({ command: 'gofmt -w {files}', files: ['*.go'] });
  let py = '';
  try {
    py = fs.readFileSync(path.join(folder, 'pyproject.toml'), 'utf8');
  } catch {
    /* no Python settings */
  }
  if (has('ruff.toml') || /\[tool\.ruff/.test(py)) out.push({ command: 'ruff format {files}', files: ['*.py'] });
  else if (/\[tool\.black/.test(py)) out.push({ command: 'black -q {files}', files: ['*.py'] });
  return out;
}
module.exports = { tidy, likely, near };
