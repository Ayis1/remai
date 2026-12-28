// What RemAI and Claude share: folders both may read, and one folder both may
// write to. The list is a file of its own, read fresh each time, because the
// app and Claude's sessions are separate programs.
const fs = require('fs');
const path = require('path');
const { decode } = require('./files');

const SKIP = new Set(['.git', 'node_modules', 'Binaries', 'Intermediate', 'Saved', 'DerivedDataCache', 'dist', '.vs', '.venv', '__pycache__']);
const SECRET = /(^|[\\/])(\.env[^\\/]*|\.npmrc|\.netrc|\.git-credentials|id_(rsa|ed25519|ecdsa)[^\\/]*|credentials[^\\/]*|secrets?\.[^\\/]*|[^\\/]*\.(pem|key|pfx|p12|dat|kdbx))$|[\\/]\.(git|ssh|aws|gnupg)([\\/]|$)/i;

class Shared {
  constructor(root) {
    this.file = path.join(root, 'shared.json');
    this.notes = path.join(root, 'shared');
    fs.mkdirSync(this.notes, { recursive: true });
  }
  folders() { try { return JSON.parse(fs.readFileSync(this.file, 'utf8')).folders.filter(f => typeof f === 'string'); } catch { return []; } }
  setFolders(list) { fs.writeFileSync(this.file, JSON.stringify({ folders: [...new Set(list)] }, null, 2)); }
  roots() { return [...this.folders(), this.notes].filter(f => fs.existsSync(f)).map(f => fs.realpathSync(f)); }

  // The real place of a file, or an error when it is not shared. Links are followed first.
  resolve(file) {
    const roots = this.roots();
    const tries = path.isAbsolute(file) ? [file] : roots.map(r => path.join(r, file));
    for (const t of tries) {
      let real; try { real = fs.realpathSync(t); } catch { continue; }
      if (!roots.some(r => real === r || real.startsWith(r + path.sep))) throw new Error(`${file} is outside the shared folders.`);
      if (SECRET.test(real)) throw new Error(`${file} can hold secrets, so it is not shared.`);
      return real;
    }
    throw new Error(`${file} was not found in the shared folders.`);
  }
  allowed(file) { if (SECRET.test(file)) throw new Error(`${file} can hold secrets, so it is not shared.`); }
  read(file) { const { path, text } = this.open(file); return { path, text }; }
  // Also with the bytes, for whoever is going to change it.
  open(file) {
    const real = this.resolve(file);
    const st = fs.statSync(real);
    if (!st.isFile()) throw new Error(`${file} is not a file.`);
    if (st.size > 4e6) throw new Error(`${file} is too big.`);
    const bytes = fs.readFileSync(real), { text } = decode(bytes);
    if (text.slice(0, 8000).includes('\0')) throw new Error(`${file} is not a text file.`);
    return { path: real, text, bytes };
  }
  // Every shared text-like file whose path fits a pattern such as *.cpp or Source/**/Skill*.h
  find(pattern = '*', max = 200) {
    pattern = pattern.replaceAll('\\', '/');
    const re = new RegExp('(^|/)' + pattern.replace(/[.+^${}()|[\]]/g, '\\$&').replace(/\*\*\/?|\*|\?/g, m => (m[1] ? '.*' : m === '*' ? '[^/]*' : '[^/]')) + '$', 'i');
    const out = [];
    const walk = dir => {
      let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const d of list) {
        if (out.length >= max) return;
        const full = path.join(dir, d.name);
        if (d.isDirectory()) { if (!SKIP.has(d.name)) walk(full); }
        else if (d.isFile() && !SECRET.test(full) && re.test(full.replaceAll('\\', '/'))) out.push(full);
      }
    };
    for (const r of this.roots()) walk(r);
    return out;
  }
  grep(what, pattern, max = 60) {
    const out = [], low = String(what).toLowerCase();
    if (!low) throw new Error('Say what to look for.');
    for (const f of this.find(pattern, 5000)) {
      let text; try { if (fs.statSync(f).size > 1e6) continue; text = decode(fs.readFileSync(f)).text; } catch { continue; }
      if (text.includes('\0')) continue;
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) if (lines[i].toLowerCase().includes(low)) { out.push(`${f}:${i + 1}: ${lines[i].trim().slice(0, 200)}`); if (out.length >= max) return out; }
    }
    return out;
  }
  // Writes a new file in the shared notes folder. Never replaces one.
  write(name, text) {
    const base = path.basename(String(name)).replace(/[^\w .()-]+/g, '-').slice(0, 80);
    if (!/\w/.test(base)) throw new Error('Give the note a name.');
    const ext = path.extname(base) || '.md', stem = path.basename(base, path.extname(base));
    for (let i = 1; ; i++) {
      const file = path.join(this.notes, i === 1 ? stem + ext : `${stem} (${i})${ext}`);
      try { fs.writeFileSync(file, text, { flag: 'wx' }); return file; } catch (e) { if (e.code !== 'EEXIST') throw e; }
    }
  }
}
module.exports = { Shared };
