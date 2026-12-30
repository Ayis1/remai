// What RemAI and Claude share: folders both may read, and one folder both may
// write to. The list is a file of its own, read fresh each time, because the
// app and Claude's sessions are separate programs.
const fs = require('fs');
const path = require('path');
const { decode } = require('./files');
const vm = require('vm');
const { execFileSync } = require('child_process');
const { fits } = require('./globs');

const SKIP = new Set([
  '.git',
  'node_modules',
  'Binaries',
  'Intermediate',
  'Saved',
  'DerivedDataCache',
  'dist',
  '.vs',
  '.venv',
  '__pycache__'
]);
const inSkip = rel =>
  rel
    .split('/')
    .slice(0, -1)
    .some(d => SKIP.has(d));
const SECRET =
  /(^|[\\/])(\.env[^\\/]*|\.npmrc|\.netrc|\.git-credentials|id_(rsa|ed25519|ecdsa)[^\\/]*|credentials[^\\/]*|secrets?\.[^\\/]*|[^\\/]*\.(pem|key|pfx|p12|dat|kdbx))$|[\\/]\.(git|ssh|aws|gnupg)([\\/]|$)/i;

class Shared {
  constructor(root) {
    this.file = path.join(root, 'shared.json');
    this.notes = path.join(root, 'shared');
    fs.mkdirSync(this.notes, { recursive: true });
  }
  folders() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8')).folders.filter(f => typeof f === 'string');
    } catch {
      return [];
    }
  }
  setFolders(list) {
    fs.writeFileSync(this.file, JSON.stringify({ folders: [...new Set(list)] }, null, 2));
  }
  roots() {
    return [...this.folders(), this.notes].filter(f => fs.existsSync(f)).map(f => fs.realpathSync(f));
  }

  // The real place of a file, or an error when it is not shared. Links are followed first.
  resolve(file) {
    const roots = this.roots();
    const tries = path.isAbsolute(file) ? [file] : roots.map(r => path.join(r, file));
    for (const t of tries) {
      let real;
      try {
        real = fs.realpathSync(t);
      } catch {
        continue;
      }
      if (!roots.some(r => real === r || real.startsWith(r + path.sep))) throw new Error(`${file} is outside the shared folders.`);
      if (SECRET.test(real)) throw new Error(`${file} can hold secrets, so it is not shared.`);
      return real;
    }
    throw new Error(`${file} was not found in the shared folders.`);
  }
  allowed(file) {
    if (SECRET.test(file)) throw new Error(`${file} can hold secrets, so it is not shared.`);
  }
  read(file) {
    const { path, text } = this.open(file);
    return { path, text };
  }
  // Also with the bytes, for whoever is going to change it.
  open(file) {
    const real = this.resolve(file);
    const st = fs.statSync(real);
    if (!st.isFile()) throw new Error(`${file} is not a file.`);
    if (st.size > 4e6) throw new Error(`${file} is too big.`);
    const bytes = fs.readFileSync(real),
      { text } = decode(bytes);
    if (text.slice(0, 8000).includes('\0')) throw new Error(`${file} is not a text file.`);
    return { path: real, text, bytes };
  }
  // Every shared text-like file whose path fits a pattern such as *.cpp or Source/**/Skill*.h
  find(pattern = '*', max = 200) {
    const wanted = fits(pattern);
    const out = [];
    const put = full => {
      if (!SECRET.test(full) && wanted(full)) out.push(full);
    };
    // In a git repository git knows which files belong to it. A folder in it with a repository of its own is asked by itself.
    const listed = dir => {
      const ask = (...a) =>
        execFileSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', 'ls-files', '-z', ...a], {
          cwd: dir,
          encoding: 'utf8',
          windowsHide: true,
          maxBuffer: 1e8,
          timeout: 20000,
          stdio: ['ignore', 'pipe', 'ignore']
        })
          .split('\0')
          .filter(Boolean);
      let own, loose;
      try {
        own = ask('-c');
        loose = ask('-o', '--exclude-standard').filter(f => !inSkip(f));
      } catch {
        return false;
      }
      for (const f of new Set([...own, ...loose])) {
        if (out.length >= max) return true;
        const full = path.join(dir, f);
        let st;
        try {
          st = fs.lstatSync(full);
        } catch {
          continue;
        } // deleted, but git was not told
        if (st.isDirectory()) {
          if (!SKIP.has(path.basename(full))) search(full);
        } else if (st.isFile()) put(full);
      }
      return true;
    };
    const search = dir => {
      if (!listed(dir)) walk(dir);
    };
    const walk = dir => {
      let list;
      try {
        list = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const d of list) {
        if (out.length >= max) return;
        const full = path.join(dir, d.name);
        if (d.isDirectory()) {
          if (!SKIP.has(d.name)) (fs.existsSync(path.join(full, '.git')) ? search : walk)(full);
        } else if (d.isFile()) put(full);
      }
    };
    for (const r of this.roots()) search(r);
    return out;
  }
  // Lines with a text, or that fit a regular expression. around: how many lines before and after to show as well.
  // Returns { text, hits, files, shown }: every hit is counted, also when only the first ones are shown.
  grep(what, { pattern, regex = false, around = 0, max = 60, room = 8500 } = {}) {
    if (!String(what || '')) throw new Error('Say what to look for.');
    around = Math.min(Math.max(0, around | 0), 10);
    let test;
    if (!regex) {
      const low = String(what).toLowerCase();
      test = lines => lines.flatMap((l, i) => (l.toLowerCase().includes(low) ? [i] : []));
    } else {
      try {
        new RegExp(what);
      } catch (e) {
        throw new Error(`That is not a regular expression: ${e.message}`);
      }
      // Some expressions never end on some lines, so this one gets a limited time.
      const box = vm.createContext({ what: String(what), lines: null }),
        run = new vm.Script(
          "(() => { const re = new RegExp(what, 'i'), out = []; for (let i = 0; i < lines.length; i++) if (re.test(lines[i].slice(0, 2000))) out.push(i); return out.join(); })()"
        );
      const until = Date.now() + 5000;
      test = lines => {
        box.lines = lines;
        try {
          const r = run.runInContext(box, { timeout: Math.max(1, until - Date.now()) });
          return r ? r.split(',').map(Number) : [];
        } catch {
          throw new Error('That expression takes too long. Use a simpler one, or search in fewer files.');
        }
      };
    }
    const out = [];
    let hits = 0,
      files = 0,
      shown = 0,
      size = 0;
    for (const f of this.find(pattern, 20000)) {
      let text;
      try {
        if (fs.statSync(f).size > 1e6) continue;
        text = decode(fs.readFileSync(f)).text;
      } catch {
        continue;
      }
      if (text.includes('\0')) continue;
      const lines = text.split(/\r?\n/),
        found = test(lines);
      if (!found.length) continue;
      hits += found.length;
      files++;
      let last = -1;
      for (const h of found) {
        if (shown >= max || size > room) break;
        const from = Math.max(last + 1, h - around),
          to = Math.min(lines.length - 1, h + around),
          block = [];
        if (around && last >= 0 && from > last + 1) block.push('--');
        for (let i = from; i <= to; i++)
          block.push(`${f}:${i + 1}${found.includes(i) ? ':' : '-'} ${(around ? lines[i].trimEnd() : lines[i].trim()).slice(0, 200)}`);
        out.push(...block);
        size += block.join('\n').length;
        last = Math.max(last, to);
        shown++;
      }
      if (around && last >= 0) out.push('');
    }
    const count = `${hits} ${hits === 1 ? 'line' : 'lines'} in ${files} ${files === 1 ? 'file' : 'files'}`;
    return {
      hits,
      files,
      shown,
      text: !hits
        ? 'Nothing was found.'
        : `${count}${shown < hits ? `, and these are the first ${shown}. Search for something narrower, or only in some files, to see the others` : ''}.\n${out.join('\n').trimEnd()}`
    };
  }
  // Writes a new file in the shared notes folder. Never replaces one.
  write(name, text) {
    const base = path
      .basename(String(name))
      .replace(/[^\w .()-]+/g, '-')
      .slice(0, 80);
    if (!/\w/.test(base)) throw new Error('Give the note a name.');
    const ext = path.extname(base) || '.md',
      stem = path.basename(base, path.extname(base));
    for (let i = 1; ; i++) {
      const file = path.join(this.notes, i === 1 ? stem + ext : `${stem} (${i})${ext}`);
      try {
        fs.writeFileSync(file, text, { flag: 'wx' });
        return file;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
    }
  }
}
module.exports = { Shared };
