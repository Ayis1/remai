// Skills in Claude's format: a folder with a SKILL.md, plus files it refers to.
// RemAI only ever reads them. Scripts inside a skill are never run.
const fs = require('fs');
const path = require('path');

const MAX = 24000;
const OWN = path.join(__dirname, '..', 'skills'); // the ones that come with RemAI, such as what it says about itself

class Skills {
  constructor(root) {
    this.dir = path.join(root, 'skills');
    fs.mkdirSync(this.dir, { recursive: true });
  }

  list() {
    const own = inside(OWN).map(s => ({ ...s, own: true })),
      names = new Set(own.map(s => s.name));
    return [...own, ...inside(this.dir).filter(s => !names.has(s.name))];
  }
  place(skill) {
    return path.join(skill.own ? OWN : this.dir, skill.folder);
  }

  // Copies a skill folder in. Links are left out, so nothing outside it comes along.
  add(from) {
    let info;
    try {
      info = head(fs.readFileSync(path.join(from, 'SKILL.md'), 'utf8'));
    } catch {
      throw new Error('That folder has no SKILL.md in it.');
    }
    if (!info.name || !info.description) throw new Error('SKILL.md needs a name and a description at the top.');
    const folder = info.name.replace(/[^\w-]+/g, '-').slice(0, 64);
    const to = path.join(this.dir, folder);
    if (fs.existsSync(to) || this.list().some(s => s.name === info.name)) throw new Error(`There is already a skill called ${info.name}.`);
    fs.cpSync(from, to, { recursive: true, filter: f => !fs.lstatSync(f).isSymbolicLink() });
    return info.name;
  }

  // A skill written in RemAI.
  write({ name, description, instructions }) {
    name = String(name)
      .trim()
      .toLowerCase()
      .replace(/[^\w-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    description = String(description).trim().replace(/\s+/g, ' ');
    if (!name || !description || !String(instructions).trim()) throw new Error('A skill needs a name, a description and instructions.');
    const to = path.join(this.dir, name);
    if (fs.existsSync(to) || this.list().some(s => s.name === name)) throw new Error(`There is already a skill called ${name}.`);
    fs.mkdirSync(to);
    fs.writeFileSync(
      path.join(to, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${String(instructions).trim()}\n`
    );
    return name;
  }
  remove(name) {
    // only out of the list: it goes to the recycle bin
    const s = this.list().find(s => s.name === name);
    return s && !s.own ? this.place(s) : undefined;
  }

  read(name, file = 'SKILL.md') {
    const skill = this.list().find(s => s.name === name);
    if (!skill) throw new Error(`There is no skill called ${name}.`);
    const base = fs.realpathSync(this.place(skill));
    let full;
    try {
      full = fs.realpathSync(path.resolve(base, String(file)));
    } catch {
      throw new Error(`${file} is not in this skill.`);
    }
    if (full !== base && !full.startsWith(base + path.sep)) throw new Error('That file is outside the skill.');
    const text = fs.readFileSync(full, 'utf8');
    if (text.includes('\0')) throw new Error('That is not a text file.');
    const others =
      file === 'SKILL.md'
        ? fs
            .readdirSync(base, { recursive: true, withFileTypes: true })
            .filter(f => f.isFile() && f.name !== 'SKILL.md')
            .slice(0, 40)
            .map(f => path.relative(base, path.join(f.parentPath, f.name)).replaceAll('\\', '/'))
        : [];
    return (
      (file === 'SKILL.md' ? text.replace(/^---[\s\S]*?\n---\s*/, '') : text).slice(0, MAX) +
      (others.length ? `\n\nOther files in this skill: ${others.join(', ')}` : '')
    );
  }
}

const inside = dir =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => {
      try {
        return { ...head(fs.readFileSync(path.join(dir, d.name, 'SKILL.md'), 'utf8')), folder: d.name };
      } catch {
        return null;
      }
    })
    .filter(s => s?.name);

// The project a skill belongs to, or '' when it is for every chat. What the user chose holds. Without a choice,
// a skill that names one of the projects is about that project.
function homeOf(skill, projects, chosen = {}) {
  if (skill.own) return '';
  if (Object.hasOwn(chosen, skill.name)) return projects.some(p => p.id === chosen[skill.name]) ? chosen[skill.name] : '';
  const words = t => t.toLowerCase().split(/[^\p{L}\p{N}]+/u),
    named = words(skill.name);
  return (
    projects.find(
      p =>
        p.name.length > 2 &&
        (named.includes(p.name.toLowerCase()) || new RegExp(`\\b${p.name.replace(/[^\w ]/g, '\\$&')} project\\b`).test(skill.description))
    )?.id || ''
  );
}

// Just the two fields RemAI needs from the YAML at the top.
function head(text) {
  const yaml = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] || '';
  const field = key => {
    const m = new RegExp(`^${key}:[ \\t]*(.*(?:\\r?\\n[ \\t]+.*)*)`, 'm').exec(yaml);
    return m
      ? m[1]
          .replace(/^[>|][-+]?\s*/, '')
          .replace(/\s*\r?\n\s+/g, ' ')
          .trim()
          .replace(/^(["'])([\s\S]*)\1$/, '$2')
          .replace(/\\"/g, '"')
      : '';
  };
  return { name: field('name'), description: field('description') };
}

module.exports = { Skills, head, homeOf };
