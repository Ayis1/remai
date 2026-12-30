// A change in git as something to read: the lines that are new, the lines that
// went, and the code around them, with the line numbers of the new file.
//   staged, uncommitted   what is not committed yet
//   a commit              what it changed
//   a branch              everything on it since it left the main one
//   a..b                  everything between the two
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { decode } = require('./files');

const NOTHING = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // the empty tree, before the first commit
const DULL =
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|composer\.lock|[^/]*\.min\.(js|css)|[^/]*\.(map|snap))$/i;
const git = (cwd, args) =>
  execFileSync('git', ['-c', 'core.quotepath=false', '-c', 'core.fsmonitor=false', ...args], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 2e8,
    timeout: 60000,
    stdio: ['ignore', 'pipe', 'pipe']
  });
const quiet = (cwd, args) => {
  try {
    return git(cwd, args).trim();
  } catch {
    return '';
  }
};

// Which change is meant, fixed to the commits as they are now: { from, to, title, live }
function which(folder, name) {
  name = String(name || '').trim();
  if (!quiet(folder, ['rev-parse', '--show-toplevel'])) throw new Error('The project is not a git repository.');
  const at = n => {
    const id = /^-/.test(n) ? '' : quiet(folder, ['rev-parse', '--verify', '--quiet', '--end-of-options', n + '^{commit}']);
    if (!id) throw new Error(`Git knows no commit or branch called ${n}.`);
    return id;
  };
  if (name === 'staged or uncommitted') name = quiet(folder, ['diff', '--cached', '--name-only', '--', '.']) ? 'staged' : 'uncommitted';
  if (name === 'staged' || name === 'uncommitted')
    return { live: name, title: name === 'staged' ? 'what is staged' : 'what is not committed yet' };
  const range = /^(.*?[^.])\.\.\.?([^.].*)?$/.exec(name);
  if (range)
    return {
      from: name.includes('...') ? quiet(folder, ['merge-base', at(range[1]), at(range[2] || 'HEAD')]) : at(range[1]),
      to: at(range[2] || 'HEAD'),
      title: name
    };
  const to = at(name),
    full = quiet(folder, ['rev-parse', '--symbolic-full-name', '--end-of-options', name]).split('\n').at(-1);
  if (/^refs\/(heads|remotes)\//.test(full) && name !== 'HEAD') {
    const main = ['origin/HEAD', 'main', 'master', 'origin/main', 'origin/master']
        .map(b => [b, quiet(folder, ['rev-parse', '--verify', '--quiet', b + '^{commit}'])])
        .find(([, id]) => id && id !== to),
      base = main && quiet(folder, ['merge-base', main[1], to]);
    if (!base || base === to)
      throw new Error(
        `${name} has nothing that is not on ${main?.[0] || 'another branch'} yet. Name a commit, or two with .. between them.`
      );
    return { from: base, to, title: `branch ${name}, since it left ${main[0]}` };
  }
  return {
    from: quiet(folder, ['rev-parse', '--verify', '--quiet', to + '^']) || NOTHING,
    to,
    title: `commit ${to.slice(0, 7)}, "${quiet(folder, ['log', '-1', '--format=%s', to])}"`
  };
}
// Returns { title, files: [{ path, label, text, lines }], left: [why] }. lines: [number, text] of the new file, to check quotes with.
function collect(folder, name, allowed = () => {}) {
  const w = typeof name === 'string' ? which(folder, name) : name,
    top = path.resolve(fs.realpathSync(folder), quiet(folder, ['rev-parse', '--show-cdup']).trim()),
    files = [],
    left = [];
  const has = !!quiet(folder, ['rev-parse', '--verify', '--quiet', 'HEAD']),
    sides = w.live === 'staged' ? ['--cached', has ? 'HEAD' : NOTHING] : w.live ? [has ? 'HEAD' : NOTHING] : [w.from, w.to];
  const diff = git(folder, [
    'diff',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--unified=15',
    '--src-prefix=a/',
    '--dst-prefix=b/',
    ...sides,
    '--',
    '.'
  ]);
  const may = rel => {
    if (DULL.test(rel)) {
      left.push(`${rel} was left out, because it is made by a tool`);
      return false;
    }
    try {
      allowed(path.join(top, rel));
      return true;
    } catch (e) {
      left.push(e.message);
      return false;
    }
  };
  for (const part of diff.split(/^diff --git /m).slice(1)) {
    const lines = part.split('\n'),
      at = lines.findIndex(l => l.startsWith('@@')),
      name = p =>
        lines
          .find(l => l.startsWith(p))
          ?.slice(p.length)
          .replace(/\t$/, ''),
      rel = [name('+++ b/'), name('--- a/')].find(x => x) || /^a\/(.*?) b\//.exec(lines[0])?.[1] || '';
    if (!rel || !may(rel)) continue;
    if (at < 0) {
      left.push(`${rel} has no text to show`);
      continue;
    }
    const out = [],
      real = [];
    let n = 0;
    for (const l of lines.slice(at)) {
      const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/.exec(l);
      if (h) {
        n = +h[1];
        if (out.length) out.push('...');
        continue;
      }
      if (l[0] === '-') {
        out.push(`      - ${l.slice(1)}`);
        real.push([null, l.slice(1), n]);
      } else if (l[0] === '+' || l[0] === ' ') {
        out.push(`${String(n).padStart(5)} ${l[0]} ${l.slice(1)}`);
        real.push([n, l.slice(1), n]);
        n++;
      }
    }
    files.push({
      path: path.join(top, rel),
      label: `${rel}${name('--- /dev/null') != null ? ' (new file)' : name('+++ /dev/null') != null ? ' (deleted)' : ''}`,
      text: out.join('\n'),
      lines: real
    });
  }
  // Files git does not know yet belong to what is not committed.
  if (w.live === 'uncommitted')
    for (const f of quiet(folder, ['ls-files', '-z', '-o', '--exclude-standard', '--full-name', '--', '.'])
      .split('\0')
      .filter(Boolean)
      .slice(0, 200)) {
      if (!may(f)) continue;
      try {
        const b = fs.readFileSync(path.join(top, f));
        if (b.length > 4e5) {
          left.push(`${f} is new and too big`);
          continue;
        }
        const text = decode(b).text.replace(/\r\n/g, '\n');
        if (text.includes('\0')) continue;
        const l = text.replace(/\n$/, '').split('\n');
        files.push({
          path: path.join(top, f),
          label: `${f} (new file)`,
          text: l.map((x, i) => `${String(i + 1).padStart(5)} + ${x}`).join('\n'),
          lines: l.map((x, i) => [i + 1, x, i + 1])
        });
      } catch {
        /* gone meanwhile */
      }
    }
  if (!files.length) throw new Error(`There is nothing to read in ${w.title}.${left.length ? ` ${left.join('. ')}.` : ''}`);
  return { title: w.title, files, left };
}
// The commits of a range as text, for a changelog.
function story(folder, name) {
  const w = typeof name === 'string' ? which(folder, name) : name;
  if (w.live) throw new Error('A changelog is about commits. Name two with .. between them, such as v1.0..HEAD.');
  const text = quiet(folder, [
    'log',
    '--no-color',
    '--no-merges',
    '--stat=100',
    '--format=%n== %h %ad %s%n%b',
    '--date=short',
    w.from === NOTHING ? w.to : `${w.from}..${w.to}`
  ]);
  if (!text) throw new Error(`There are no commits in ${w.title}.`);
  return {
    title: w.title,
    files: [{ path: path.join(folder, 'commits'), label: `The commits of ${w.title}, the newest first`, text }],
    left: []
  };
}
const READ =
  'You see a change in git. Lines with + are new, lines with - were taken out, and the others are around them. The numbers are the lines of the new file.';
// The commit a project stands on, or null.
const here = folder => {
  try {
    return git(folder, ['rev-parse', 'HEAD']).trim() || null;
  } catch {
    return null;
  }
};
module.exports = { here, which, collect, story, READ };
