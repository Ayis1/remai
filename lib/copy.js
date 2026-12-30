// A separate copy of a project to work in, so that nobody trips over half a
// change. It is a worktree of the same git repository, with the changes that
// are not committed yet. What was made there goes back into the project's own
// folder, on the same branch, when it fits. When it does not, nothing is written.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const BIG = 1e9,
  LOOSE = 500; // a project past this many bytes, or loose files, is not copied
const KITS = new Set(['node_modules', '.venv', 'venv', 'vendor']); // installed things that git ignores and checks need
const SECRET =
  /(^|\/)(\.env[^/]*|\.npmrc|\.netrc|id_(rsa|ed25519|ecdsa)[^/]*|credentials[^/]*|secrets?\.[^/]*|[^/]*\.(pem|key|pfx|p12|kdbx))$/i;
// No hooks of the project run, because nobody asked for what they do.
const git = (cwd, args, how = {}) =>
  execFileSync(
    'git',
    ['-c', 'core.longpaths=true', '-c', 'core.fsmonitor=false', ...(how.hooks ? [] : ['-c', 'core.hooksPath=/dev/null']), ...args],
    { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 2e8, timeout: how.time || 60000, stdio: ['ignore', 'pipe', 'pipe'] }
  );
const quiet = (cwd, args) => {
  try {
    return git(cwd, args);
  } catch {
    return null;
  }
};
const bytesOf = f => {
  try {
    return fs.readFileSync(f);
  } catch {
    return null;
  }
};
const same = (a, b) => (a && b ? a.equals(b) : a === b);
const lf = b => b && b.toString('latin1').replace(/\r\n/g, '\n');

// Counted from the folder, because git writes out short names such as RUNNER~1, and then the two paths do not fit together.
const topOf = folder => {
  const up = quiet(folder, ['rev-parse', '--show-cdup']);
  return up == null ? null : path.resolve(fs.realpathSync(folder), up.trim());
};
const branchOf = folder => (quiet(folder, ['symbolic-ref', '-q', 'HEAD']) || quiet(folder, ['rev-parse', 'HEAD']) || '').trim();
// Every path that differs from the last commit, new files as well.
const dirty = (top, paths = []) =>
  (quiet(top, ['status', '--porcelain=v1', '-z', '-uall', '--no-renames', '--ignore-submodules=all', '--', ...paths]) || '')
    .split('\0')
    .filter(Boolean)
    .map(l => ({ how: l.slice(0, 2), file: l.slice(3) }));

// Why this project cannot be copied, or ''.
function cannot(folder) {
  const top = topOf(folder);
  if (!top) return 'The project is not a git repository.';
  if (quiet(top, ['rev-parse', '--verify', 'HEAD']) == null) return 'The repository has no commit yet.';
  if (fs.existsSync(path.join(top, '.gitmodules'))) return 'The repository has submodules, and a copy would miss them.';
  const size = (quiet(top, ['ls-tree', '-r', '-l', 'HEAD']) || '')
    .split('\n')
    .reduce((n, l) => n + (+/^\S+ \S+ \S+\s+(\d+)/.exec(l)?.[1] || 0), 0);
  if (size > BIG) return `The repository is ${(size / 1e9).toFixed(1)} GB, which is a lot to copy.`;
  if (dirty(top).filter(d => d.how === '??').length > LOOSE) return 'There are too many files git does not know yet.';
  return '';
}
// Makes the copy in `dir`. Returns { dir, folder, branch }: folder is where the project is inside it.
// With `at` it is the project as it was at that commit, without what was changed later.
function make(folder, dir, at) {
  const top = topOf(folder),
    rel = path.relative(top, fs.realpathSync(folder));
  remove(folder, dir);
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  git(top, ['worktree', 'add', '--detach', dir, at || 'HEAD'], { time: 300000 });
  for (const { file } of at ? [] : dirty(top)) {
    const from = path.join(top, file),
      to = path.join(dir, file);
    if (SECRET.test(file)) continue;
    let st = null;
    try {
      st = fs.lstatSync(from);
    } catch {
      /* deleted */
    }
    if (!st) fs.rmSync(to, { force: true });
    else if (st.isFile()) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
  for (const d of (quiet(top, ['ls-files', '-z', '-o', '-i', '--exclude-standard', '--directory']) || '').split('\0')) {
    const name = d.replace(/\/$/, '');
    if (!d.endsWith('/') || !KITS.has(path.posix.basename(name))) continue;
    const to = path.join(dir, name);
    if (!fs.existsSync(to))
      try {
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.symlinkSync(path.join(top, name), to, 'junction');
      } catch {
        /* the check will say what it misses */
      }
  }
  return { dir, folder: fs.realpathSync(path.join(dir, rel)), branch: branchOf(top) };
}
// Links to the real node_modules and the like go first, by themselves, so that nothing is deleted through them.
function unlink(dir, deep = 0) {
  let list;
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const d of list) {
    const f = path.join(dir, d.name);
    if (d.isSymbolicLink()) {
      try {
        fs.rmdirSync(f);
      } catch {
        fs.unlinkSync(f);
      }
    } else if (d.isDirectory() && d.name !== '.git' && deep < 12) unlink(f, deep + 1);
  }
}
function remove(folder, dir) {
  if (fs.existsSync(dir)) {
    unlink(dir);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
  }
  const top = topOf(folder);
  if (top) quiet(top, ['worktree', 'prune']);
}
// A file the copy got from git can end its lines differently from the real one. Before it is changed they are made the same.
function level(from, to) {
  const a = bytesOf(from),
    b = bytesOf(to);
  if (a && b && !a.equals(b) && lf(a) === lf(b)) fs.writeFileSync(to, a);
}

// Puts files into the project: [{ rel, before, after }], with the bytes the work began with. A file that somebody
// changed meanwhile is merged. Returns { files: [{ path, before, after }] }, or { clash: [names], why } and then nothing was written.
function bring(folder, list, branch) {
  if (branch && branchOf(folder) !== branch)
    return {
      clash: list.map(f => f.rel),
      why: `The project is on another branch now. The work was made on ${branch.replace('refs/heads/', '')}.`
    };
  const out = [],
    clash = [];
  for (const { rel, before, after } of list) {
    const full = path.join(folder, rel),
      now = bytesOf(full);
    if (same(now, after)) continue;
    if (same(now, before)) {
      out.push({ path: full, before: now, after });
      continue;
    }
    const mixed = now && before && merge(now, before, after);
    if (mixed) out.push({ path: full, before: now, after: mixed, mixed: true });
    else clash.push(rel.replaceAll('\\', '/'));
  }
  if (clash.length)
    return {
      clash,
      why: `${clash.join(', ')} ${clash.length === 1 ? 'was' : 'were'} changed by someone else in the same place meanwhile.`
    };
  const done = [];
  try {
    for (const f of out) {
      fs.mkdirSync(path.dirname(f.path), { recursive: true });
      fs.writeFileSync(f.path, f.after);
      done.push(f);
    }
  } catch (e) {
    for (const f of done)
      if (f.before) fs.writeFileSync(f.path, f.before);
      else fs.rmSync(f.path, { force: true });
    return { clash: list.map(f => f.rel), why: e.message };
  }
  return { files: out };
}
function merge(now, before, after) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'remai-merge-'));
  try {
    const put = (n, b) => {
      const f = path.join(dir, n);
      fs.writeFileSync(f, b);
      return f;
    };
    return execFileSync('git', ['merge-file', '-p', put('now', now), put('before', before), put('after', after)], {
      windowsHide: true,
      maxBuffer: 2e8,
      stdio: ['ignore', 'pipe', 'ignore']
    });
  } catch {
    return null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
// Commits only these files, and leaves everything else as it is. The hooks of the project run, as for any commit. Returns the short name of the commit.
function commit(folder, paths, message) {
  const top = topOf(folder),
    rel = paths.map(p => path.relative(top, p).replaceAll('\\', '/')),
    fresh = dirty(top, rel)
      .filter(d => d.how === '??')
      .map(d => d.file);
  try {
    if (fresh.length) git(top, ['add', '--', ...fresh]);
    git(top, ['commit', '-q', '-m', message, '--only', '--', ...rel], { hooks: true, time: 600000 });
    return { name: git(top, ['rev-parse', '--short', 'HEAD']).trim() };
  } catch (e) {
    if (fresh.length) quiet(top, ['reset', '-q', '--', ...fresh]);
    return {
      problem: String(e.stderr || e.message)
        .trim()
        .split('\n')
        .slice(-3)
        .join(' ')
        .slice(0, 300)
    };
  }
}
// Which of these had changes of somebody else that are not committed.
const unsaved = (folder, paths = []) => {
  const top = topOf(folder);
  return top
    ? dirty(
        top,
        paths.map(p => path.relative(top, p).replaceAll('\\', '/'))
      ).map(d => path.join(top, d.file))
    : [];
};
module.exports = { cannot, make, remove, level, bring, commit, unsaved, topOf, branchOf };
