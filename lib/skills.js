// Skills in Claude's format: a folder with a SKILL.md, plus files it refers to.
// RemAI only ever reads them. Scripts inside a skill are never run.
const fs = require('fs');
const path = require('path');

const MAX = 24000;

class Skills {
  constructor(root) { this.dir = path.join(root, 'skills'); fs.mkdirSync(this.dir, { recursive: true }); }

  list() {
    return fs.readdirSync(this.dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => {
      try { return { ...head(fs.readFileSync(path.join(this.dir, d.name, 'SKILL.md'), 'utf8')), folder: d.name }; } catch { return null; }
    }).filter(s => s?.name);
  }

  // Copies a skill folder in. Links are left out, so nothing outside it comes along.
  add(from) {
    let info;
    try { info = head(fs.readFileSync(path.join(from, 'SKILL.md'), 'utf8')); } catch { throw new Error('That folder has no SKILL.md in it.'); }
    if (!info.name || !info.description) throw new Error('SKILL.md needs a name and a description at the top.');
    const folder = info.name.replace(/[^\w-]+/g, '-').slice(0, 64);
    const to = path.join(this.dir, folder);
    if (fs.existsSync(to)) throw new Error(`There is already a skill called ${info.name}.`);
    fs.cpSync(from, to, { recursive: true, filter: f => !fs.lstatSync(f).isSymbolicLink() });
    return info.name;
  }

  read(name, file = 'SKILL.md') {
    const skill = this.list().find(s => s.name === name);
    if (!skill) throw new Error(`There is no skill called ${name}.`);
    const base = fs.realpathSync(path.join(this.dir, skill.folder));
    let full;
    try { full = fs.realpathSync(path.resolve(base, String(file))); } catch { throw new Error(`${file} is not in this skill.`); }
    if (full !== base && !full.startsWith(base + path.sep)) throw new Error('That file is outside the skill.');
    const text = fs.readFileSync(full, 'utf8');
    if (text.includes('\0')) throw new Error('That is not a text file.');
    const others = file === 'SKILL.md' ? fs.readdirSync(base, { recursive: true, withFileTypes: true }).filter(f => f.isFile() && f.name !== 'SKILL.md')
      .slice(0, 40).map(f => path.relative(base, path.join(f.parentPath, f.name)).replaceAll('\\', '/')) : [];
    return (file === 'SKILL.md' ? text.replace(/^---[\s\S]*?\n---\s*/, '') : text).slice(0, MAX) + (others.length ? `\n\nOther files in this skill: ${others.join(', ')}` : '');
  }
}

// Just the two fields RemAI needs from the YAML at the top.
function head(text) {
  const yaml = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] || '';
  const field = key => {
    const m = new RegExp(`^${key}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, 'm').exec(yaml);
    return m ? m[1].replace(/^[>|][-+]?\s*/, '').replace(/\s*\r?\n\s+/g, ' ').trim().replace(/^(["'])([\s\S]*)\1$/, '$2').replace(/\\"/g, '"') : '';
  };
  return { name: field('name'), description: field('description') };
}

module.exports = { Skills };
