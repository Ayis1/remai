// @ts-check
// Conversations and settings as plain JSON files, one file per conversation.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { jobOf, gather } = require('./projects');
const { writeJson, change, patient } = require('./files');

class Store {
  constructor(root) {
    this.root = root;
    this.dir = path.join(root, 'conversations');
    this.traces = path.join(root, 'traces');
    this.totalsFile = path.join(root, 'totals.json');
    this.settingsFile = path.join(root, 'settings.json');
    fs.mkdirSync(this.dir, { recursive: true });
    fs.mkdirSync(this.traces, { recursive: true });
    this.items = new Map();
    this.seen = new Map(); // when a chat was last changed before it was read here
    this.written = new Map(); // what this program last saved, to tell its own changes from Claude's
    for (const name of fs.readdirSync(this.dir)) if (name.endsWith('.json')) this.load(name.slice(0, -5));
    try {
      this.totals = JSON.parse(fs.readFileSync(this.totalsFile, 'utf8'));
    } catch {
      this.totals = {};
    }
    try {
      this.prefs = JSON.parse(fs.readFileSync(this.settingsFile, 'utf8'));
    } catch {
      this.prefs = {};
    }
  }

  load(id) {
    try {
      const file = path.join(this.dir, id + '.json'),
        at = fs.statSync(file).mtimeMs,
        text = patient(() => fs.readFileSync(file, 'utf8'), 10);
      this.seen.set(id, at);
      const c = JSON.parse(text);
      if (c.id === id && Array.isArray(c.messages)) {
        this.items.set(id, c);
        return c;
      }
    } catch {
      /* leave an unreadable file alone */
    }
    return null;
  }
  // Tells when another program, such as Claude's connector, adds or changes a chat.
  /** @param {(id: string) => boolean} mine @param {(c: import('./types').Chat) => void} changed @param {(id: string) => void} [gone] */
  watch(mine, changed, gone = () => {}) {
    const waiting = new Map();
    const look = (id, tries = 0) => {
      if (mine(id)) return;
      const file = path.join(this.dir, id + '.json');
      let text;
      try {
        text = patient(() => fs.readFileSync(file, 'utf8'), 10);
      } catch {
        // Away for a moment while it is replaced, held by a virus scanner, or removed: a job that found nothing to do.
        setTimeout(() => {
          if (fs.existsSync(file)) {
            if (tries < 20) look(id, tries + 1);
          } else if (this.items.delete(id)) gone(id);
        }, 300);
        return;
      }
      if (this.written.get(id) === text) return this.seen.set(id, fs.statSync(file).mtimeMs);
      const c = this.load(id);
      if (c) changed(c);
    };
    this.watcher = fs.watch(this.dir, (_e, name) => {
      const id = /^([0-9a-f-]{36})\.json$/.exec(name || '')?.[1];
      if (!id || waiting.has(id)) return;
      waiting.set(
        id,
        setTimeout(() => {
          waiting.delete(id);
          look(id);
        }, 60)
      );
    });
    // Windows does not always tell of the last change. A job would then seem to run on, so jobs at work are looked at by time as well.
    setInterval(() => {
      for (const c of this.items.values())
        if (c.beat && !waiting.has(c.id)) {
          let at = 0;
          try {
            at = fs.statSync(path.join(this.dir, c.id + '.json')).mtimeMs;
          } catch {
            /* removed */
          }
          if (at !== this.seen.get(c.id)) look(c.id);
        }
      for (const f of fs.readdirSync(this.dir)) {
        const id = f.slice(0, -5);
        if (f.endsWith('.json') && !this.seen.has(id) && !waiting.has(id)) look(id);
      } // a new one can be missed too
    }, 2000).unref();
  }
  static working(c) {
    return !!c?.beat && Date.now() - c.beat < 30000;
  }
  // Something for a job that is running: an answer to its question, or a correction. by: 'claude' or 'you'.
  say(id, text, by) {
    text = String(text).trim().slice(0, 4000);
    if (!text || !/^[0-9a-f-]{36}$/.test(id)) return;
    fs.mkdirSync(path.join(this.root, 'jobs'), { recursive: true });
    fs.appendFileSync(path.join(this.root, 'jobs', id + '.said'), JSON.stringify({ at: Date.now(), by, text }) + '\n');
  }
  askStop(id) {
    fs.writeFileSync(path.join(this.dir, id + '.stop'), '');
  }

  create(title) {
    const c = { id: crypto.randomUUID(), title, createdAt: Date.now(), updatedAt: Date.now(), messages: [] };
    this.items.set(c.id, c);
    return c;
  }
  get(id) {
    return this.items.get(id) || null;
  }
  has(id) {
    return this.items.has(id);
  }
  list(projects = []) {
    return gather(
      [...this.items.values()].map(c => ({
        id: c.id,
        title: c.title,
        updatedAt: c.updatedAt,
        from: c.from,
        shared: !!c.shared,
        working: Store.working(c),
        project: c.project,
        to: c.from ? undefined : c.messages.findLast(m => m.role === 'user')?.to,
        job: jobOf(c, projects, Store.working(c))
      }))
    ).sort((a, b) => b.updatedAt - a.updatedAt);
  }
  save(c) {
    if (!this.items.has(c.id)) return;
    this.written.set(c.id, JSON.stringify(c, null, 2));
    writeJson(path.join(this.dir, c.id + '.json'), c);
  }
  rename(id, title) {
    const c = this.get(id);
    if (c && title.trim()) {
      c.title = title.trim().slice(0, 120);
      this.save(c);
    }
  }
  remove(id) {
    const all = list => list.flatMap(m => [m, ...(m.versions || []).filter(Boolean).flatMap(all)]);
    const c = this.get(id),
      gone = all([...(c?.messages || []), ...(c?.left?.messages || [])]);
    for (const m of gone) this.removeTrace(m.id);
    for (const kept of ['undo', 'jobs']) fs.rmSync(path.join(this.root, kept, id + '.json'), { force: true });
    if (/^[0-9a-f-]{36}$/.test(id))
      for (const dir of ['work', 'jobs', 'outputs', 'pictures']) {
        let all = [];
        try {
          all = fs.readdirSync(path.join(this.root, dir));
        } catch {
          /* not made yet */
        }
        for (const f of all) if (f.startsWith(id)) fs.rmSync(path.join(this.root, dir, f), { force: true });
      }
    for (const kept of [id, ...gone.flatMap(m => (m.parts || []).map(p => p.id)).filter(Boolean)]) {
      fs.rmSync(path.join(this.root, 'apps', path.basename(kept) + '.html'), { force: true });
      fs.rmSync(path.join(this.root, 'outputs', path.basename(kept) + '.txt'), { force: true });
      fs.rmSync(path.join(this.root, 'undo', path.basename(kept) + '.json'), { force: true });
    }
    if (this.items.delete(id)) fs.rmSync(path.join(this.dir, id + '.json'), { force: true });
  }
  traceFile(id) {
    return /^[0-9a-f-]{36}$/.test(id || '') ? path.join(this.traces, id + '.json') : null;
  }
  trace(id) {
    try {
      return JSON.parse(fs.readFileSync(this.traceFile(id), 'utf8'));
    } catch {
      return null;
    }
  }
  saveTrace(t) {
    fs.writeFileSync(this.traceFile(t.id), JSON.stringify(t));
  }
  share(id, on) {
    const c = this.get(id);
    if (c) {
      c.shared = !!on;
      this.save(c);
    }
  }
  // What every token of a reply looked like takes far more room than the reply, and is only looked at soon after.
  // The replies themselves, and everything else about a chat or a job, stay. Returns how many files went.
  tidy(now = Date.now(), days = { job: 14, chat: 60 }) {
    const owner = new Map();
    const all = list => list.flatMap(m => [m, ...(m.versions || []).filter(Boolean).flatMap(all)]); // earlier versions of a reply count too
    for (const c of this.items.values()) for (const m of all([...c.messages, ...(c.left?.messages || [])])) if (m.id) owner.set(m.id, c);
    let gone = 0;
    for (const name of fs.readdirSync(this.traces)) {
      const file = path.join(this.traces, name),
        c = owner.get(name.slice(0, -5));
      let old;
      try {
        old = (now - fs.statSync(file).mtimeMs) / 864e5;
      } catch {
        continue;
      }
      // One without a reply was left by a chat that was deleted. A day of patience, because a reply is saved after its first tokens.
      if (c ? old > (c.job ? days.job : days.chat) : old > 1) {
        fs.rmSync(file, { force: true });
        gone++;
      }
    }
    return gone;
  }
  removeTrace(id) {
    const f = this.traceFile(id);
    if (f) fs.rmSync(f, { force: true });
  }

  // Running totals per model. They stay when a chat is deleted.
  count(model, s) {
    // The app and every worker count, so the file is the truth and not what this program remembers.
    this.totals = change(this.totalsFile, all => {
      const t = (all[model] ||= { replies: 0, tokens: 0, thinking: 0, prompt: 0, writeMs: 0 });
      t.replies++;
      t.tokens += s.tokens;
      t.thinking += s.thinking;
      t.prompt += s.promptTokens || 0;
      t.writeMs += s.writeMs || 0;
      return all;
    });
  }

  // How fast each model wrote its last ten answers, in chats and in jobs. since(model): what is older does not count.
  /** @param {(model: string) => number} [since] */
  pace(since = () => 0) {
    const all = {};
    for (const c of this.items.values())
      for (const m of c.messages)
        if (m.role === 'assistant' && m.stats?.writeMs && m.stats.tokens && !m.stats.easy)
          (all[m.model] ||= []).push([m.at, m.stats.tokens, m.stats.writeMs]);
    return Object.fromEntries(
      Object.entries(all).map(([model, list]) => {
        const from = since(model),
          last = list
            .filter(([at]) => at > from)
            .sort((a, b) => b[0] - a[0])
            .slice(0, 10),
          sum = i => last.reduce((n, x) => n + x[i], 0);
        return [model, last.length ? sum(1) / (sum(2) / 1000) : null];
      })
    );
  }

  settings(patch) {
    if (patch) {
      Object.assign(this.prefs, patch);
      writeJson(this.settingsFile, this.prefs);
    }
    return this.prefs;
  }
}

module.exports = { Store };
