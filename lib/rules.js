// The rules of a project, which every job and project chat there is given. You
// and Claude write them. A local model has no way to, because a weak model or a
// web page must not change what every later job obeys. They are kept in RemAI's
// own folder, one file per project, read fresh each time.
//   rule   what always holds, in one or two sentences
//   topic  a link to a part of the project's own documents, by heading, given to
//          the jobs whose files fit it
//   limit  files that models may not change, which RemAI enforces itself
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeJson, decode } = require('./files');
const { under, slash } = require('./globs');

const CORE = 4000; // characters all rules together may take, about 1,000 tokens
const TOPIC = 6000; // and one topic
const TOPICS = 12000; // and all topics of one job
const HISTORY = 100;
const SOURCES = ['CLAUDE.md', 'AGENTS.md', '.claude/CLAUDE.md'];
const KINDS = { rule: 'R', topic: 'T', limit: 'L' };

class Rules {
  constructor(root, project) {
    Object.assign(this, { project, file: path.join(root, 'rules', project.id + '.json') });
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.data = { next: 1, items: [], log: [], sources: {} };
    }
  }
  get items() {
    return this.data.items;
  }
  of(kind) {
    return this.items.filter(i => i.kind === kind);
  }

  /* ---------- Writing ---------- */
  // add: [{ kind, ... }], change: [{ id, ... }], remove: [id]. All of it or nothing. by: 'claude' or 'you'.
  write({ add = [], change = [], remove = [], checked = false }, by, why = '') {
    const items = structuredClone(this.items),
      steps = [];
    let next = this.data.next;
    const at = id => {
      const i = items.findIndex(x => x.id === String(id).trim().toUpperCase());
      if (i < 0) throw new Error(`There is no ${id}. There are: ${items.map(x => x.id).join(', ') || 'none yet'}.`);
      return i;
    };
    for (const id of remove) {
      const i = at(id);
      steps.push({ was: items[i], at: i });
      items.splice(i, 1);
    }
    for (const { id, ...now } of change) {
      const i = at(id),
        was = items[i],
        made = this.clean({ ...was, ...now, kind: was.kind });
      if (JSON.stringify(made) !== JSON.stringify(was)) {
        items[i] = made;
        steps.push({ was, now: made });
      }
    }
    for (const one of add) {
      const made = this.clean({ ...one, id: KINDS[one.kind] + next++ });
      items.push(made);
      steps.push({ now: made });
    }
    const size = items.filter(i => i.kind === 'rule').reduce((n, i) => n + i.text.length + 3, 0);
    if (size > CORE)
      throw new Error(
        `The rules would be ${size} characters together, and ${CORE} fit. Shorten some, or link to the document with a topic instead.`
      );
    const first = !this.data.log.length;
    if (steps.length)
      this.data.log = [
        ...this.data.log,
        { id: crypto.randomUUID(), at: Date.now(), by, why: String(why).trim().slice(0, 300), steps }
      ].slice(-HISTORY);
    if (checked || (first && by === 'claude')) this.data.sources = this.prints();
    Object.assign(this.data, { items, next });
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    writeJson(this.file, this.data);
    return steps.length;
  }
  clean(i) {
    const line = (v, what, most) => {
      v = String(v ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!v) throw new Error(`${what} is missing.`);
      if (v.length > most) throw new Error(`${what} is longer than ${most} characters.`);
      return v;
    };
    if (i.kind === 'rule') return { id: i.id, kind: 'rule', text: line(i.text, 'The text of a rule', 1000) };
    if (i.kind === 'limit') {
      under(line(i.text, 'The pattern of a limit', 200));
      return { id: i.id, kind: 'limit', text: slash(i.text) };
    }
    if (i.kind !== 'topic') throw new Error('It has to be a rule, a topic or a limit.');
    const when = (Array.isArray(i.when) ? i.when : String(i.when || '').split(',')).map(w => slash(w)).filter(Boolean);
    when.forEach(under);
    const t = {
      id: i.id,
      kind: 'topic',
      name: line(i.name, 'The name of a topic', 80),
      file: slash(line(i.file, 'The file of a topic', 300)),
      heading: line(i.heading, 'The heading of a topic', 200).replace(/^#+\s*/, ''),
      when
    };
    this.part(t); // an error when it is not there
    return t;
  }
  // Corrections that became a rule, or that nobody wants one for.
  settle(ids) {
    this.data.settled = [...new Set([...(this.data.settled || []), ...ids])].slice(-500);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    writeJson(this.file, this.data);
  }
  // Takes one change back, unless the same rule was changed again since.
  undo(id) {
    const entry = this.data.log.find(e => e.id === id);
    if (!entry || entry.undone) return;
    const items = structuredClone(this.items);
    for (const s of [...entry.steps].reverse()) {
      const i = s.now ? items.findIndex(x => x.id === s.now.id) : -1;
      if (s.now ? JSON.stringify(items[i]) !== JSON.stringify(s.now) : items.some(x => x.id === s.was.id))
        throw new Error('It was changed again since, so undoing would lose that. Change it above instead.');
      if (!s.now) items.splice(s.at, 0, s.was);
      else if (s.was) items[i] = s.was;
      else items.splice(i, 1);
    }
    if (items.filter(i => i.kind === 'rule').reduce((n, i) => n + i.text.length + 3, 0) > CORE)
      throw new Error('There is no room for it any more. Shorten another rule first.');
    entry.undone = Date.now();
    this.data.items = items;
    writeJson(this.file, this.data);
  }

  /* ---------- Reading ---------- */
  // The part of a document under a heading, up to the next one of the same or a higher level.
  part({ file, heading, name }) {
    const home = fs.realpathSync(this.project.folder);
    let full, text;
    try {
      full = fs.realpathSync(path.join(home, file));
    } catch {
      throw new Error(`${file} is not in the project any more, so the topic ${name} has no text.`);
    }
    if (!full.startsWith(home + path.sep) || !/\.(md|mdx|markdown|txt|rst)$/i.test(full))
      throw new Error(`A topic links to a text document inside the project, and ${file} is not one.`);
    text = decode(fs.readFileSync(full)).text.replace(/\r\n/g, '\n');
    const plain = s => s.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase(),
      out = [];
    let level = 0,
      code = false;
    for (const l of text.split('\n')) {
      if (/^\s*(```|~~~)/.test(l)) code = !code;
      const h = !code && /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
      if (h && level && h[1].length <= level) break;
      if (h && !level && plain(h[2]) === plain(heading)) level = h[1].length;
      if (level) out.push(l);
    }
    if (!level) throw new Error(`${file} has no heading "${heading}", so the topic ${name} has no text.`);
    return out.join('\n').trim();
  }
  prints() {
    const out = {};
    for (const f of SOURCES)
      try {
        out[f] = crypto
          .createHash('sha256')
          .update(fs.readFileSync(path.join(this.project.folder, f)))
          .digest('hex')
          .slice(0, 16);
      } catch {
        /* not there */
      }
    return out;
  }
  // What somebody has to look at, because the project went on.
  stale() {
    if (!this.items.length) return [];
    const now = this.prints(),
      was = this.data.sources,
      out = [];
    if (Object.keys(was).length || this.data.log.some(e => e.by === 'claude'))
      for (const f of new Set([...Object.keys(now), ...Object.keys(was)]))
        if (now[f] !== was[f])
          out.push(`${f} ${!now[f] ? 'is gone' : !was[f] ? 'is new' : 'changed'} since the rules were checked against it.`);
    for (const t of this.of('topic'))
      try {
        this.part(t);
      } catch (e) {
        out.push(e.message);
      }
    return out;
  }
  // The limit that covers a file, or nothing.
  limit(file) {
    const rel = path.relative(this.project.folder, file);
    let real = rel;
    try {
      real = path.relative(fs.realpathSync(this.project.folder), file);
    } catch {
      /* the folder is gone */
    }
    return this.of('limit').find(l => {
      const f = under(l.text);
      return f(rel) || f(real);
    })?.text;
  }
  core() {
    return this.of('rule')
      .map(r => `- ${r.text}`)
      .join('\n');
  }
  // What a job is given: { text, count, topics, problems }. names: topics Claude asked for.
  give(files, names = []) {
    const topics = this.of('topic'),
      low = s => s.toLowerCase().trim(),
      problems = [];
    for (const n of names)
      if (!topics.some(t => low(t.name) === low(n) || low(t.id) === low(n)))
        throw new Error(`There is no topic called ${n}. There are: ${topics.map(t => t.name).join(', ') || 'none'}.`);
    const home = fs.realpathSync(this.project.folder),
      rel = files.map(f => path.relative(home, f));
    const asked = t => names.some(n => low(t.name) === low(n) || low(t.id) === low(n));
    const mine = topics.filter(t => asked(t) || t.when.some(w => rel.some(under(w)))).sort((a, b) => asked(b) - asked(a)),
      given = [],
      parts = [];
    let left = TOPICS;
    for (const t of mine) {
      let text;
      try {
        text = this.part(t);
      } catch (e) {
        problems.push(e.message);
        continue;
      }
      const most = Math.min(TOPIC, left);
      if (most < 500) {
        problems.push(`There was no room for the topic ${t.name}.`);
        continue;
      }
      if (text.length > most) {
        text = text.slice(0, most).replace(/\n[^\n]*$/, '') + '\n[The rest does not fit]';
        problems.push(`The topic ${t.name} is long, so only its first ${most} characters were given.`);
      }
      left -= text.length;
      given.push(t.name);
      parts.push(`<topic name="${t.name}" from="${t.file}">\n${text}\n</topic>`);
    }
    const core = this.core();
    return {
      count: this.of('rule').length,
      topics: given,
      problems,
      text: [
        core && `Rules of this project. They hold for everything you do here:\n${core}`,
        parts.length && `From the project's own documents, about the files you work on:\n${parts.join('\n\n')}`
      ]
        .filter(Boolean)
        .join('\n\n')
    };
  }
}

// The documents the rules can be drafted from, the likely ones first.
function documents(folder) {
  const out = [];
  const walk = (dir, deep) => {
    let list;
    try {
      list = fs.readdirSync(path.join(folder, dir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of list) {
      const rel = path.posix.join(dir, d.name);
      if (d.isFile() && /\.(md|mdx)$/i.test(d.name) && !/^(changelog|license)/i.test(d.name))
        out.push({ file: rel, size: fs.statSync(path.join(folder, rel)).size });
      else if (
        d.isDirectory() &&
        deep < 2 &&
        /^(docs?|documentation|adr|design|\.claude|\.github|architecture)$/i.test(deep ? 'docs' : d.name)
      )
        walk(rel, deep + 1);
    }
  };
  walk('', 0);
  const rank = f => (/^(CLAUDE|AGENTS)\.md$/i.test(f) ? 0 : /claude|contributing|architect|convention|style|master|rules/i.test(f) ? 1 : 2);
  return out.sort((a, b) => rank(a.file) - rank(b.file) || a.file.localeCompare(b.file)).slice(0, 25);
}
module.exports = { Rules, documents, CORE };
